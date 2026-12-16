import { gcm } from '@noble/ciphers/aes.js';
import { randomBytes } from '@noble/ciphers/utils.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

export const VAULT_PBKDF2_ITERATIONS = 120_000;

export interface EncryptedEnvelope {
  v: 1;
  alg: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256';
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export interface E2eeWorkspaceEnvelope extends EncryptedEnvelope {
  e2ee: true;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function isEncryptedEnvelope(value: unknown): value is EncryptedEnvelope {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  return (
    obj.v === 1 &&
    obj.alg === 'AES-256-GCM' &&
    obj.kdf === 'PBKDF2-SHA256' &&
    typeof obj.iterations === 'number' &&
    Number.isFinite(obj.iterations) &&
    obj.iterations >= 10000 &&
    typeof obj.salt === 'string' &&
    obj.salt.length > 0 &&
    typeof obj.iv === 'string' &&
    obj.iv.length > 0 &&
    typeof obj.ciphertext === 'string' &&
    obj.ciphertext.length > 0
  );
}

export function isE2eeWorkspaceEnvelope(value: unknown): value is E2eeWorkspaceEnvelope {
  if (!isEncryptedEnvelope(value)) return false;
  return (value as unknown as Record<string, unknown>).e2ee === true;
}

export async function deriveAesKey(
  passphrase: string,
  saltBytes: Uint8Array,
  iterations = VAULT_PBKDF2_ITERATIONS
): Promise<Uint8Array> {
  return pbkdf2Async(sha256, passphrase, saltBytes, {
    c: iterations,
    dkLen: 32,
    asyncTick: 4,
  });
}

export function encryptTextWithKey(
  plaintext: string,
  key: Uint8Array,
  saltBase64: string,
  iterations = VAULT_PBKDF2_ITERATIONS
): EncryptedEnvelope {
  const iv = randomBytes(12);
  const plainBytes = textEncoder.encode(plaintext);
  const cipher = gcm(key, iv);
  const encrypted = cipher.encrypt(plainBytes);
  return {
    v: 1,
    alg: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations,
    salt: saltBase64,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(encrypted),
  };
}

export function decryptTextWithKey(
  envelope: EncryptedEnvelope,
  key: Uint8Array
): string {
  const iv = base64ToBytes(envelope.iv);
  const cipherBytes = base64ToBytes(envelope.ciphertext);
  const cipher = gcm(key, iv);
  const plainBytes = cipher.decrypt(cipherBytes);
  return textDecoder.decode(plainBytes);
}

export async function encryptWithPassphrase(
  plaintext: string,
  passphrase: string
): Promise<{ envelope: EncryptedEnvelope; key: Uint8Array; saltBase64: string }> {
  const saltBytes = randomBytes(16);
  const saltBase64 = bytesToBase64(saltBytes);
  const key = await deriveAesKey(passphrase, saltBytes, VAULT_PBKDF2_ITERATIONS);
  const envelope = encryptTextWithKey(plaintext, key, saltBase64, VAULT_PBKDF2_ITERATIONS);
  return { envelope, key, saltBase64 };
}

export async function decryptWithPassphrase(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<{ plaintext: string; key: Uint8Array; saltBase64: string }> {
  const saltBytes = base64ToBytes(envelope.salt);
  const key = await deriveAesKey(passphrase, saltBytes, envelope.iterations);
  const plaintext = decryptTextWithKey(envelope, key);
  return { plaintext, key, saltBase64: envelope.salt };
}

export async function encryptE2eeWorkspace(
  workspaceJson: string,
  passphrase: string
): Promise<{ envelope: E2eeWorkspaceEnvelope; key: Uint8Array; saltBase64: string }> {
  const { envelope, key, saltBase64 } = await encryptWithPassphrase(
    workspaceJson,
    passphrase
  );
  return {
    envelope: { ...envelope, e2ee: true },
    key,
    saltBase64,
  };
}

export function encryptE2eeWorkspaceWithKey(
  workspaceJson: string,
  key: Uint8Array,
  saltBase64: string
): E2eeWorkspaceEnvelope {
  return {
    ...encryptTextWithKey(workspaceJson, key, saltBase64, VAULT_PBKDF2_ITERATIONS),
    e2ee: true,
  };
}

export interface EncryptedExportEnvelope extends EncryptedEnvelope {
  app: 'InkPad';
  encryptedExport: true;
  originalFormat: string;
  originalFilename: string;
  originalMimeType: string;
  encoding: 'utf8' | 'base64';
}

export function isEncryptedExportEnvelope(
  value: unknown
): value is EncryptedExportEnvelope {
  if (!isEncryptedEnvelope(value)) return false;
  const obj = value as unknown as Record<string, unknown>;
  return (
    obj.app === 'InkPad' &&
    obj.encryptedExport === true &&
    typeof obj.originalFormat === 'string' &&
    typeof obj.originalFilename === 'string' &&
    typeof obj.originalMimeType === 'string' &&
    (obj.encoding === 'utf8' || obj.encoding === 'base64')
  );
}

export async function decryptEncryptedExport(
  envelope: EncryptedExportEnvelope,
  passphrase: string
): Promise<string> {
  try {
    const { plaintext } = await decryptWithPassphrase(envelope, passphrase);
    return plaintext;
  } catch {
    throw new Error('Incorrect export password.');
  }
}
