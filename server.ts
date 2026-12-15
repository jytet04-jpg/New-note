import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { createServer as createViteServer } from 'vite';
import type { ViteDevServer } from 'vite';

interface PasswordRecord {
  salt: string;
  hash: string;
}

interface SessionRecord {
  token: string;
  role: 'HOST' | 'CLIENT';
  ip: string;
  userAgent: string;
  createdAt: number;
  expiresAt: number;
}

interface RateLimitRecord {
  count: number;
  resetAt: number;
}

interface WorkspacePayload {
  notes: unknown[];
  notebooks: unknown[];
  tags: unknown[];
  history: unknown[];
  nextId: number;
}

const PRIMARY_PORT = Number(process.env.INKPAD_PORT || 3000);
const DEFAULT_LAN_PORT = 8765;
const TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 60 * 1000;
const MAX_LOGIN_ATTEMPTS = 5;

// Server-side secret signing fallback (in-memory only, never persisted)
const SESSION_SIGNING_SECRET =
  (process.env.SESSION_SECRET || '').trim() || crypto.randomBytes(32).toString('hex');
const ENV_PASSCODE = (process.env.LAN_ADMIN_PASSCODE || '').trim();

let envPasswordRecord: PasswordRecord | null = ENV_PASSCODE
  ? hashPassword(ENV_PASSCODE)
  : null;
let claimedPasswordRecord: PasswordRecord | null = null;

let lanServer: http.Server | null = null;
let lanRunning = false;
let lanPort = DEFAULT_LAN_PORT;
let workspaceVersion = 1;
let sharedWorkspace: WorkspacePayload = {
  notes: [],
  notebooks: [],
  tags: [],
  history: [],
  nextId: 1,
};

const activeSessions = new Map<string, SessionRecord>();
const loginAttemptsByIp = new Map<string, RateLimitRecord>();

function hashPassword(password: string): PasswordRecord {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password: string, record: PasswordRecord): boolean {
  try {
    const derived = crypto.scryptSync(password, record.salt, 64);
    const stored = Buffer.from(record.hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function getActivePasswordRecord(): PasswordRecord | null {
  if (envPasswordRecord) return envPasswordRecord;
  return claimedPasswordRecord;
}

function getClientIp(req: Request): string {
  const raw = req.socket?.remoteAddress || req.ip || 'unknown';
  return raw.replace(/^::ffff:/, '');
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = loginAttemptsByIp.get(ip);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    return {
      allowed: false,
      retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailedAttempt(ip: string): void {
  const now = Date.now();
  const entry = loginAttemptsByIp.get(ip);
  if (!entry || now > entry.resetAt) {
    loginAttemptsByIp.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
}

function clearRateLimit(ip: string): void {
  loginAttemptsByIp.delete(ip);
}

function createSession(role: 'HOST' | 'CLIENT', req: Request): string {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const sig = crypto
    .createHmac('sha256', SESSION_SIGNING_SECRET)
    .update(rawToken)
    .digest('hex')
    .slice(0, 16);
  const token = `${rawToken}.${sig}`;
  const now = Date.now();
  activeSessions.set(token, {
    token,
    role,
    ip: getClientIp(req),
    userAgent: String(req.headers['user-agent'] || 'Unknown Device').slice(0, 120),
    createdAt: now,
    expiresAt: now + TOKEN_TTL_MS,
  });
  return token;
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [key, session] of activeSessions.entries()) {
    if (now > session.expiresAt) {
      activeSessions.delete(key);
    }
  }
}

function authenticateBearer(req: Request): SessionRecord | null {
  pruneExpiredSessions();
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const presented = header.slice(7).trim();
  if (!presented) return null;

  for (const [storedKey, session] of activeSessions.entries()) {
    const a = Buffer.from(presented);
    const b = Buffer.from(storedKey);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return session;
    }
  }
  return null;
}

function requireLanAuth(req: Request, res: Response, next: NextFunction): void {
  const session = authenticateBearer(req);
  if (!session) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  (req as Request & { lanSession?: SessionRecord }).lanSession = session;
  next();
}

function requireHostAuth(req: Request, res: Response, next: NextFunction): void {
  const session = authenticateBearer(req);
  if (!session || session.role !== 'HOST') {
    res.status(401).json({ error: 'Host authorization required' });
    return;
  }
  (req as Request & { lanSession?: SessionRecord }).lanSession = session;
  next();
}

function getLanUrls(port: number): string[] {
  const nets = os.networkInterfaces();
  const urls: string[] = [];
  for (const name of Object.keys(nets)) {
    const addrs = nets[name] || [];
    for (const net of addrs) {
      if (net.family === 'IPv4' && !net.internal && !net.address.startsWith('169.254.')) {
        urls.push(`http://${net.address}:${port}`);
      }
    }
  }
  if (urls.length === 0) {
    urls.push(`http://127.0.0.1:${port}`);
  }
  return urls;
}

function validateWorkspacePayload(body: unknown): WorkspacePayload | null {
  if (!body || typeof body !== 'object') return null;
  const candidate = body as Record<string, unknown>;
  if (
    !Array.isArray(candidate.notes) ||
    !Array.isArray(candidate.notebooks) ||
    !Array.isArray(candidate.tags) ||
    !Array.isArray(candidate.history)
  ) {
    return null;
  }
  const nextId =
    typeof candidate.nextId === 'number' && Number.isFinite(candidate.nextId) && candidate.nextId >= 1
      ? Math.floor(candidate.nextId)
      : 1;
  return {
    notes: candidate.notes,
    notebooks: candidate.notebooks,
    tags: candidate.tags,
    history: candidate.history,
    nextId,
  };
}

function getActiveClientCount(): number {
  pruneExpiredSessions();
  let count = 0;
  for (const s of activeSessions.values()) {
    if (s.role === 'CLIENT') count += 1;
  }
  return count;
}

function listConnectedClients(): Array<{
  ip: string;
  userAgent: string;
  connectedAt: number;
}> {
  pruneExpiredSessions();
  const list: Array<{ ip: string; userAgent: string; connectedAt: number }> = [];
  for (const s of activeSessions.values()) {
    if (s.role === 'CLIENT') {
      list.push({
        ip: s.ip,
        userAgent: s.userAgent,
        connectedAt: s.createdAt,
      });
    }
  }
  return list;
}

function isValidLanPort(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1024 &&
    value <= 65535 &&
    value !== PRIMARY_PORT
  );
}

async function mountStaticOrVite(app: express.Express, viteDev: ViteDevServer | null): Promise<void> {
  if (viteDev) {
    app.use(viteDev.middlewares);
    return;
  }
  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if ((req.method !== 'GET' && req.method !== 'HEAD') || req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }
}

async function startDedicatedLanServer(
  port: number,
  viteDev: ViteDevServer | null
): Promise<void> {
  if (lanServer) {
    await stopDedicatedLanServer();
  }

  const lanApp = express();
  lanApp.use(express.json({ limit: '10mb' }));

  lanApp.get('/api/lan/mode', (_req, res) => {
    res.json({
      isLanClient: true,
      serverRunning: true,
      port,
      urls: getLanUrls(port),
      hasPassword: true,
      envLocked: Boolean(envPasswordRecord),
      activeClients: getActiveClientCount(),
      workspaceVersion,
    });
  });

  lanApp.post('/api/lan/login', (req, res) => {
    const ip = getClientIp(req);
    const limit = checkRateLimit(ip);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many failed password attempts. Try again in ${limit.retryAfterSec}s.`,
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const record = getActivePasswordRecord();
    if (!record || !password || !verifyPassword(password, record)) {
      recordFailedAttempt(ip);
      res.status(401).json({ error: 'Incorrect local network password' });
      return;
    }

    clearRateLimit(ip);
    const token = createSession('CLIENT', req);
    res.json({
      token,
      role: 'CLIENT',
      workspace: sharedWorkspace,
      version: workspaceVersion,
    });
  });

  lanApp.post('/api/lan/logout', requireLanAuth, (req, res) => {
    const session = (req as Request & { lanSession?: SessionRecord }).lanSession;
    if (session) {
      activeSessions.delete(session.token);
    }
    res.json({ ok: true });
  });

  lanApp.get('/api/lan/workspace', requireLanAuth, (_req, res) => {
    res.json({
      workspace: sharedWorkspace,
      version: workspaceVersion,
    });
  });

  lanApp.put('/api/lan/workspace', requireLanAuth, (req, res) => {
    const parsed = validateWorkspacePayload(req.body?.workspace ?? req.body);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid workspace payload' });
      return;
    }
    sharedWorkspace = parsed;
    workspaceVersion += 1;
    res.json({ ok: true, version: workspaceVersion });
  });

  await mountStaticOrVite(lanApp, viteDev);

  await new Promise<void>((resolve, reject) => {
    const srv = http.createServer(lanApp);
    const onError = (err: Error) => {
      srv.removeListener('listening', onListening);
      reject(err);
    };
    const onListening = () => {
      srv.removeListener('error', onError);
      lanServer = srv;
      lanRunning = true;
      lanPort = port;
      resolve();
    };
    srv.once('error', onError);
    srv.once('listening', onListening);
    srv.listen(port, '0.0.0.0');
  });
}

async function stopDedicatedLanServer(): Promise<void> {
  if (!lanServer) {
    lanRunning = false;
    return;
  }
  const srv = lanServer;
  lanServer = null;
  lanRunning = false;
  await new Promise<void>((resolve) => {
    srv.close(() => resolve());
  });
}

async function bootstrap(): Promise<void> {
  const isProd = process.env.NODE_ENV === 'production';
  const primaryApp = express();
  primaryApp.use(express.json({ limit: '10mb' }));

  let viteDev: ViteDevServer | null = null;
  if (!isProd) {
    viteDev = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
  }

  // Primary Host API routes
  primaryApp.get('/api/lan/mode', (req, res) => {
    const session = authenticateBearer(req);
    res.json({
      isLanClient: false,
      serverRunning: lanRunning,
      port: lanPort,
      urls: lanRunning ? getLanUrls(lanPort) : [],
      hasPassword: Boolean(getActivePasswordRecord()),
      envLocked: Boolean(envPasswordRecord),
      hostAuthenticated: Boolean(session && session.role === 'HOST'),
      activeClients: getActiveClientCount(),
      clients: session?.role === 'HOST' ? listConnectedClients() : [],
      workspaceVersion,
    });
  });

  primaryApp.post('/api/lan/login', (req, res) => {
    const ip = getClientIp(req);
    const limit = checkRateLimit(ip);
    if (!limit.allowed) {
      res.status(429).json({
        error: `Too many failed password attempts. Try again in ${limit.retryAfterSec}s.`,
      });
      return;
    }

    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const record = getActivePasswordRecord();
    if (!record || !password || !verifyPassword(password, record)) {
      recordFailedAttempt(ip);
      res.status(401).json({ error: 'Incorrect local network password' });
      return;
    }

    clearRateLimit(ip);
    const token = createSession('HOST', req);
    res.json({
      token,
      role: 'HOST',
      serverRunning: lanRunning,
      port: lanPort,
      urls: lanRunning ? getLanUrls(lanPort) : [],
      activeClients: getActiveClientCount(),
      clients: listConnectedClients(),
      workspaceVersion,
    });
  });

  primaryApp.post('/api/lan/start', async (req, res) => {
    const existingRecord = getActivePasswordRecord();
    const existingSession = authenticateBearer(req);

    const requestedPort =
      req.body?.port !== undefined ? Number(req.body.port) : DEFAULT_LAN_PORT;
    if (!isValidLanPort(requestedPort)) {
      res.status(400).json({
        error: `Port must be between 1024 and 65535 (excluding ${PRIMARY_PORT}).`,
      });
      return;
    }

    const rawPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';

    // If a password or env passcode already exists, require valid HOST Bearer auth (or matching password)
    let issuedToken: string | null = null;
    if (existingRecord) {
      if (!existingSession || existingSession.role !== 'HOST') {
        if (!rawPassword || !verifyPassword(rawPassword, existingRecord)) {
          res.status(401).json({ error: 'Valid password or host session required' });
          return;
        }
        issuedToken = createSession('HOST', req);
      } else if (rawPassword.length >= 4 && !envPasswordRecord) {
        claimedPasswordRecord = hashPassword(rawPassword);
        // Revoke old client tokens when password rotates
        for (const [k, s] of activeSessions.entries()) {
          if (s.role === 'CLIENT') activeSessions.delete(k);
        }
      }
    } else {
      if (rawPassword.length < 4 || rawPassword.length > 128) {
        res.status(400).json({
          error: 'Please set a password between 4 and 128 characters.',
        });
        return;
      }
      claimedPasswordRecord = hashPassword(rawPassword);
      issuedToken = createSession('HOST', req);
    }

    const parsedWorkspace = validateWorkspacePayload(req.body?.workspace);
    if (parsedWorkspace) {
      sharedWorkspace = parsedWorkspace;
      workspaceVersion += 1;
    }

    try {
      await startDedicatedLanServer(requestedPort, viteDev);
      res.json({
        ok: true,
        token: issuedToken,
        serverRunning: true,
        port: lanPort,
        urls: getLanUrls(lanPort),
        activeClients: getActiveClientCount(),
        clients: listConnectedClients(),
        workspaceVersion,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to start LAN server';
      res.status(500).json({ error: msg });
    }
  });

  primaryApp.post('/api/lan/stop', requireHostAuth, async (_req, res) => {
    await stopDedicatedLanServer();
    for (const [k, s] of activeSessions.entries()) {
      if (s.role === 'CLIENT') activeSessions.delete(k);
    }
    if (!envPasswordRecord) {
      claimedPasswordRecord = null;
    }
    res.json({
      ok: true,
      serverRunning: false,
      urls: [],
      activeClients: 0,
    });
  });

  primaryApp.post('/api/lan/password', requireHostAuth, (req, res) => {
    if (envPasswordRecord) {
      res.status(400).json({
        error: 'Password is managed by LAN_ADMIN_PASSCODE environment configuration.',
      });
      return;
    }
    const newPassword = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (newPassword.length < 4 || newPassword.length > 128) {
      res.status(400).json({ error: 'Password must be between 4 and 128 characters.' });
      return;
    }
    claimedPasswordRecord = hashPassword(newPassword);
    // Disconnect existing remote clients so unauthorized devices must re-enter the new password
    for (const [k, s] of activeSessions.entries()) {
      if (s.role === 'CLIENT') activeSessions.delete(k);
    }
    res.json({ ok: true, activeClients: 0 });
  });

  primaryApp.post('/api/lan/revoke-all', requireHostAuth, (_req, res) => {
    for (const [k, s] of activeSessions.entries()) {
      if (s.role === 'CLIENT') activeSessions.delete(k);
    }
    res.json({ ok: true, activeClients: 0 });
  });

  primaryApp.get('/api/lan/workspace', requireLanAuth, (_req, res) => {
    res.json({
      workspace: sharedWorkspace,
      version: workspaceVersion,
    });
  });

  primaryApp.put('/api/lan/workspace', requireLanAuth, (req, res) => {
    const parsed = validateWorkspacePayload(req.body?.workspace ?? req.body);
    if (!parsed) {
      res.status(400).json({ error: 'Invalid workspace payload' });
      return;
    }
    sharedWorkspace = parsed;
    workspaceVersion += 1;
    res.json({ ok: true, version: workspaceVersion });
  });

  await mountStaticOrVite(primaryApp, viteDev);

  primaryApp.listen(PRIMARY_PORT, '0.0.0.0', () => {
    console.log(`InkPad server listening on http://0.0.0.0:${PRIMARY_PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start InkPad server:', err);
  process.exit(1);
});
