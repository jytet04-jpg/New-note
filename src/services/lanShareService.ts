import { E2eeWorkspaceEnvelope } from './cryptoService';
import { DatabaseState } from './notesRepository';

export type SharedLanWorkspace = DatabaseState | E2eeWorkspaceEnvelope;

export interface LanClientInfo {
  ip: string;
  userAgent: string;
  connectedAt: number;
}

export interface LanStatus {
  isLanClient: boolean;
  serverRunning: boolean;
  httpsEnabled?: boolean;
  certFingerprint?: string | null;
  e2ee?: boolean;
  port: number;
  urls: string[];
  hasPassword: boolean;
  envLocked: boolean;
  hostAuthenticated?: boolean;
  activeClients: number;
  clients?: LanClientInfo[];
  workspaceVersion: number;
}

interface CapacitorLocalNetworkPlugin {
  getStatus: () => Promise<LanStatus>;
  startServer: (opts: {
    port: number;
    password: string;
    workspaceJson: string;
  }) => Promise<LanStatus>;
  stopServer: () => Promise<LanStatus>;
  updatePassword: (opts: { password: string }) => Promise<LanStatus>;
  revokeAllSessions: () => Promise<LanStatus>;
  updateWorkspace: (opts: { workspaceJson: string }) => Promise<{ ok: boolean; version: number }>;
  saveExportFile?: (opts: {
    filename: string;
    mimeType: string;
    base64Data: string;
  }) => Promise<{ ok: boolean; filename: string; location: string; uri?: string }>;
  shareExportFile?: (opts: {
    filename: string;
    mimeType: string;
    base64Data: string;
  }) => Promise<{ ok: boolean; filename: string; location: string; uri?: string }>;
  addListener?: (
    eventName: 'workspaceUpdated',
    listener: (data: { workspaceJson: string; version: number }) => void
  ) =>
    | Promise<{ remove: () => Promise<void> | void }>
    | { remove: () => Promise<void> | void };
}

interface WindowWithCapacitor extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    Plugins?: {
      LocalNetwork?: CapacitorLocalNetworkPlugin;
    };
  };
}

export function isCapacitorNativePlatform(): boolean {
  if (typeof window === 'undefined') return false;
  const w = window as WindowWithCapacitor;
  return Boolean(w.Capacitor?.isNativePlatform?.());
}

export function getCapacitorLanPlugin(): CapacitorLocalNetworkPlugin | null {
  if (typeof window === 'undefined') return null;
  const w = window as WindowWithCapacitor;
  if (w.Capacitor?.isNativePlatform?.() && w.Capacitor?.Plugins?.LocalNetwork) {
    return w.Capacitor.Plugins.LocalNetwork;
  }
  return null;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

export async function fetchLanMode(token?: string | null): Promise<LanStatus> {
  const cap = getCapacitorLanPlugin();
  if (cap) {
    return cap.getStatus();
  }
  const headers: Record<string, string> = {};
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller ? window.setTimeout(() => controller.abort(), 3500) : null;
  try {
    const res = await fetch('/api/lan/mode', {
      headers,
      cache: 'no-store',
      signal: controller?.signal,
    });
    return parseJsonOrThrow<LanStatus>(res);
  } finally {
    if (timeoutId !== null) window.clearTimeout(timeoutId);
  }
}

export async function loginLan(password: string): Promise<{
  token: string;
  role: 'HOST' | 'CLIENT';
  workspace?: SharedLanWorkspace;
  version: number;
  serverRunning?: boolean;
  httpsEnabled?: boolean;
  certFingerprint?: string | null;
  e2ee?: boolean;
  port?: number;
  urls?: string[];
  activeClients?: number;
  clients?: LanClientInfo[];
}> {
  const res = await fetch('/api/lan/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  return parseJsonOrThrow(res);
}

export async function logoutLan(token: string): Promise<void> {
  const cap = getCapacitorLanPlugin();
  if (cap) return;
  await fetch('/api/lan/logout', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => undefined);
}

export async function startLanServer(opts: {
  password: string;
  port: number;
  workspace: SharedLanWorkspace;
  token?: string | null;
}): Promise<{ status: LanStatus; token: string | null }> {
  const cap = getCapacitorLanPlugin();
  if (cap) {
    const status = await cap.startServer({
      port: opts.port,
      password: opts.password,
      workspaceJson: JSON.stringify(opts.workspace),
    });
    return { status, token: 'native-host' };
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.token) {
    headers.Authorization = `Bearer ${opts.token}`;
  }
  const res = await fetch('/api/lan/start', {
    method: 'POST',
    headers,
    body: JSON.stringify({
      password: opts.password,
      port: opts.port,
      workspace: opts.workspace,
    }),
  });
  const data = await parseJsonOrThrow<{
    ok: boolean;
    token: string | null;
    serverRunning: boolean;
    httpsEnabled?: boolean;
    certFingerprint?: string | null;
    e2ee?: boolean;
    port: number;
    urls: string[];
    activeClients: number;
    clients?: LanClientInfo[];
    workspaceVersion: number;
  }>(res);

  return {
    token: data.token ?? opts.token ?? null,
    status: {
      isLanClient: false,
      serverRunning: data.serverRunning,
      httpsEnabled: data.httpsEnabled ?? true,
      certFingerprint: data.certFingerprint ?? null,
      e2ee: data.e2ee ?? false,
      port: data.port,
      urls: data.urls,
      hasPassword: true,
      envLocked: false,
      hostAuthenticated: true,
      activeClients: data.activeClients,
      clients: data.clients,
      workspaceVersion: data.workspaceVersion,
    },
  };
}

export async function stopLanServer(token: string): Promise<LanStatus> {
  const cap = getCapacitorLanPlugin();
  if (cap) {
    return cap.stopServer();
  }
  const res = await fetch('/api/lan/stop', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  const data = await parseJsonOrThrow<{
    ok: boolean;
    serverRunning: boolean;
    httpsEnabled?: boolean;
    certFingerprint?: string | null;
    urls: string[];
    activeClients: number;
  }>(res);
  return {
    isLanClient: false,
    serverRunning: data.serverRunning,
    httpsEnabled: data.httpsEnabled ?? true,
    certFingerprint: data.certFingerprint ?? null,
    e2ee: false,
    port: 8765,
    urls: data.urls,
    hasPassword: false,
    envLocked: false,
    hostAuthenticated: true,
    activeClients: data.activeClients,
    clients: [],
    workspaceVersion: 1,
  };
}

export async function updateLanPassword(
  password: string,
  token: string
): Promise<{ activeClients: number }> {
  const cap = getCapacitorLanPlugin();
  if (cap) {
    const status = await cap.updatePassword({ password });
    return { activeClients: status.activeClients };
  }
  const res = await fetch('/api/lan/password', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ password }),
  });
  return parseJsonOrThrow<{ activeClients: number }>(res);
}

export async function revokeAllLanSessions(
  token: string
): Promise<{ activeClients: number }> {
  const cap = getCapacitorLanPlugin();
  if (cap) {
    const status = await cap.revokeAllSessions();
    return { activeClients: status.activeClients };
  }
  const res = await fetch('/api/lan/revoke-all', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
  });
  return parseJsonOrThrow<{ activeClients: number }>(res);
}

export async function pullLanWorkspace(
  token: string
): Promise<{ workspace: SharedLanWorkspace; version: number }> {
  const res = await fetch('/api/lan/workspace', {
    headers: { Authorization: `Bearer ${token}` },
    cache: 'no-store',
  });
  return parseJsonOrThrow<{ workspace: SharedLanWorkspace; version: number }>(res);
}

export async function pushLanWorkspace(
  workspace: SharedLanWorkspace,
  token: string
): Promise<{ version: number }> {
  const cap = getCapacitorLanPlugin();
  if (cap) {
    return cap.updateWorkspace({ workspaceJson: JSON.stringify(workspace) });
  }
  const res = await fetch('/api/lan/workspace', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ workspace }),
  });
  return parseJsonOrThrow<{ version: number }>(res);
}
