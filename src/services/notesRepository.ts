import {
  AppSettings,
  DeleteNotebookAction,
  Note,
  NoteAttachment,
  NoteBlock,
  Notebook,
  NoteHistory,
  NoteSortOrder,
  Tag,
} from '../types/models';
import {
  decryptWithPassphrase,
  EncryptedEnvelope,
  encryptTextWithKey,
  encryptWithPassphrase,
  hashPasscode,
  isEncryptedEnvelope,
  isHashedPasscode,
  VAULT_PBKDF2_ITERATIONS,
} from './cryptoService';
import {
  enqueueStorageWrite,
  idbDelete,
  idbGet,
  idbSet,
  isIndexedDbAvailable,
} from './indexedDbStorage';

const DB_STORAGE_KEY = 'ls_notes_database_v1';
const ENCRYPTED_VAULT_KEY = 'ls_notes_encrypted_vault_v1';
const PLAIN_OPT_OUT_KEY = 'ls_notes_plain_opt_out_v1';
const SETTINGS_STORAGE_KEY = 'ls_notes_settings_v1';
const DISPLAY_THEME_KEY = 'ls_notes_display_theme_v1';
export const MINDMAP_OFFSETS_STORAGE_KEY = 'ls_notes_mindmap_offsets_v1';
export const MINDMAP_NAV_MODE_STORAGE_KEY = 'ls_notes_mindmap_nav_mode_v1';
export const MINDMAP_HIDDEN_FOLDERS_STORAGE_KEY = 'ls_notes_mindmap_hidden_folders_v1';

const MAX_HISTORY_DATA_URI_LENGTH = 16_384;
const MAX_HISTORY_PER_NOTE = 25;

export interface MindMapPrefs {
  offsets: Record<string, { dx: number; dy: number }>;
  hiddenFolders: string[];
  navMode: boolean;
}

export interface StorageWriteResult {
  ok: boolean;
  quotaExceeded?: boolean;
  error?: string;
}

export interface StorageBootstrapResult {
  vaultEncrypted: boolean;
  plainOptOut: boolean;
  initialDb: DatabaseState;
  settings: AppSettings;
  mindMapPrefs: MindMapPrefs;
  usingIndexedDb: boolean;
}

export interface DatabaseState {
  notes: Note[];
  notebooks: Notebook[];
  tags: Tag[];
  history: NoteHistory[];
  nextId: number;
  privateSafePasscode?: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'SYSTEM',
  accentColorHex: '#7C4DFF',
  defaultNoteColorMode: 'RANDOM',
  chosenDefaultColorHex: '#FFFFFF',
  timeDisplayMode: 'SHOW_BOTH',
  defaultNoteViewMode: 'GRID',
  defaultEditorMode: 'BASIC',
  editorFontFamily: 'Roboto',
  editorFontSizeSp: 16,
  spellCheckEnabled: true,
  autoSaveSeconds: 2,
  privateSafePasscode: '',
  autoLockMinutes: 1,
  trashRetentionDays: 30,
};

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const obj = err as { name?: string; code?: number; message?: string };
  return (
    obj.name === 'QuotaExceededError' ||
    obj.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    obj.code === 22 ||
    obj.code === 1014 ||
    (typeof obj.message === 'string' && obj.message.toLowerCase().includes('quota'))
  );
}

export function createEmptyDatabaseState(): DatabaseState {
  return {
    notes: [],
    notebooks: [],
    tags: [],
    history: [],
    nextId: 1,
  };
}

export const DEFAULT_MINDMAP_PREFS: MindMapPrefs = {
  offsets: {},
  hiddenFolders: [],
  navMode: false,
};

function normalizeParsedDatabaseState(parsed: unknown): DatabaseState {
  if (!parsed || typeof parsed !== 'object') {
    return createEmptyDatabaseState();
  }
  const candidate = parsed as Partial<DatabaseState>;
  const rawPasscode =
    typeof candidate.privateSafePasscode === 'string'
      ? candidate.privateSafePasscode.trim()
      : undefined;
  const normalizedPasscode =
    rawPasscode && rawPasscode.length > 0
      ? isHashedPasscode(rawPasscode)
        ? rawPasscode
        : hashPasscode(rawPasscode)
      : undefined;
  return {
    notes: Array.isArray(candidate.notes) ? candidate.notes : [],
    notebooks: Array.isArray(candidate.notebooks) ? candidate.notebooks : [],
    tags: Array.isArray(candidate.tags) ? candidate.tags : [],
    history: Array.isArray(candidate.history) ? candidate.history : [],
    nextId: typeof candidate.nextId === 'number' ? candidate.nextId : 1,
    ...(normalizedPasscode ? { privateSafePasscode: normalizedPasscode } : {}),
  };
}

function normalizeMindMapPrefs(raw: unknown): MindMapPrefs {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_MINDMAP_PREFS };
  }
  const obj = raw as Partial<MindMapPrefs>;
  const offsets: Record<string, { dx: number; dy: number }> = {};
  if (obj.offsets && typeof obj.offsets === 'object') {
    for (const [k, v] of Object.entries(obj.offsets)) {
      if (
        v &&
        typeof v === 'object' &&
        typeof (v as { dx?: unknown }).dx === 'number' &&
        typeof (v as { dy?: unknown }).dy === 'number'
      ) {
        offsets[k] = {
          dx: (v as { dx: number }).dx,
          dy: (v as { dy: number }).dy,
        };
      }
    }
  }
  const hiddenFolders = Array.isArray(obj.hiddenFolders)
    ? obj.hiddenFolders.filter((item): item is string => typeof item === 'string')
    : [];
  return {
    offsets,
    hiddenFolders,
    navMode: Boolean(obj.navMode),
  };
}

export function loadPlainMindMapPrefs(): MindMapPrefs {
  const result: MindMapPrefs = { offsets: {}, hiddenFolders: [], navMode: false };
  try {
    const rawOffsets = localStorage.getItem(MINDMAP_OFFSETS_STORAGE_KEY);
    if (rawOffsets) {
      const parsed = JSON.parse(rawOffsets);
      if (parsed && typeof parsed === 'object') {
        result.offsets = normalizeMindMapPrefs({ offsets: parsed }).offsets;
      }
    }
  } catch {
    // Ignore parse error
  }
  try {
    const rawHidden = localStorage.getItem(MINDMAP_HIDDEN_FOLDERS_STORAGE_KEY);
    if (rawHidden) {
      const parsed = JSON.parse(rawHidden);
      if (Array.isArray(parsed)) {
        result.hiddenFolders = parsed.filter(
          (item): item is string => typeof item === 'string'
        );
      }
    }
  } catch {
    // Ignore parse error
  }
  try {
    result.navMode = localStorage.getItem(MINDMAP_NAV_MODE_STORAGE_KEY) === 'true';
  } catch {
    // Ignore
  }
  return result;
}

export function savePlainMindMapPrefs(prefs: MindMapPrefs): void {
  const normalized = normalizeMindMapPrefs(prefs);
  try {
    localStorage.setItem(MINDMAP_OFFSETS_STORAGE_KEY, JSON.stringify(normalized.offsets));
    localStorage.setItem(
      MINDMAP_HIDDEN_FOLDERS_STORAGE_KEY,
      JSON.stringify(normalized.hiddenFolders)
    );
    localStorage.setItem(
      MINDMAP_NAV_MODE_STORAGE_KEY,
      normalized.navMode ? 'true' : 'false'
    );
  } catch {
    // Ignore quota errors
  }
}

export function clearPlainMindMapPrefs(): void {
  removeLegacyLocalKeys([
    MINDMAP_OFFSETS_STORAGE_KEY,
    MINDMAP_HIDDEN_FOLDERS_STORAGE_KEY,
    MINDMAP_NAV_MODE_STORAGE_KEY,
  ]);
}

export function saveDisplayThemePref(settings: Pick<AppSettings, 'themeMode' | 'accentColorHex'>): void {
  try {
    localStorage.setItem(
      DISPLAY_THEME_KEY,
      JSON.stringify({
        themeMode: settings.themeMode,
        accentColorHex: settings.accentColorHex,
      })
    );
  } catch {
    // Ignore quota issues
  }
}

function loadDisplayThemeFallback(): AppSettings {
  try {
    const raw = localStorage.getItem(DISPLAY_THEME_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AppSettings>;
      return {
        ...DEFAULT_SETTINGS,
        ...(parsed.themeMode ? { themeMode: parsed.themeMode } : {}),
        ...(parsed.accentColorHex ? { accentColorHex: parsed.accentColorHex } : {}),
      };
    }
  } catch {
    // Fallback
  }
  return DEFAULT_SETTINGS;
}

function scrubPlaintextSecretsForEncryptedVault(settings: AppSettings): void {
  saveDisplayThemePref(settings);
  removeLegacyLocalKeys([SETTINGS_STORAGE_KEY]);
  clearPlainMindMapPrefs();
  if (isIndexedDbAvailable()) {
    void enqueueStorageWrite(async () => {
      try {
        await idbDelete(SETTINGS_STORAGE_KEY);
      } catch {
        // Ignore IndexedDB cleanup error
      }
    });
  }
}

function normalizeSettingsRecord(rawObj: Partial<AppSettings> | null | undefined): {
  settings: AppSettings;
  migrated: boolean;
} {
  const merged: AppSettings = {
    ...DEFAULT_SETTINGS,
    ...(rawObj || {}),
  };
  if (merged.privateSafePasscode && !isHashedPasscode(merged.privateSafePasscode)) {
    return {
      settings: {
        ...merged,
        privateSafePasscode: hashPasscode(merged.privateSafePasscode),
      },
      migrated: true,
    };
  }
  return { settings: merged, migrated: false };
}

function removeLegacyLocalKeys(keys: string[]): void {
  try {
    for (const key of keys) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore localStorage cleanup issues
  }
}

export function hasEncryptedVault(): boolean {
  try {
    const raw = localStorage.getItem(ENCRYPTED_VAULT_KEY);
    if (!raw) return false;
    return isEncryptedEnvelope(JSON.parse(raw));
  } catch {
    return false;
  }
}

export function isPlainOptOutSet(): boolean {
  try {
    return localStorage.getItem(PLAIN_OPT_OUT_KEY) === '1';
  } catch {
    return false;
  }
}

export function setPlainOptOut(value: boolean): void {
  try {
    if (value) {
      localStorage.setItem(PLAIN_OPT_OUT_KEY, '1');
    } else {
      localStorage.removeItem(PLAIN_OPT_OUT_KEY);
    }
  } catch {
    // Ignore storage issues safely
  }
  if (isIndexedDbAvailable()) {
    void enqueueStorageWrite(async () => {
      try {
        if (value) {
          await idbSet(PLAIN_OPT_OUT_KEY, '1');
        } else {
          await idbDelete(PLAIN_OPT_OUT_KEY);
        }
      } catch {
        // Ignore IndexedDB opt-out mirror failure
      }
    });
  }
}

export function loadDatabaseState(): DatabaseState {
  try {
    const raw = localStorage.getItem(DB_STORAGE_KEY);
    if (raw) {
      return normalizeParsedDatabaseState(JSON.parse(raw));
    }
  } catch {
    // Fallback to clean DB
  }
  return createEmptyDatabaseState();
}

export function saveDatabaseState(state: DatabaseState): StorageWriteResult {
  try {
    localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(state));
    return { ok: true };
  } catch (err) {
    const quotaExceeded = isQuotaExceededError(err);
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? 'Storage quota exceeded. Export a backup or remove large attachments.'
        : 'Failed to save workspace locally.',
    };
  }
}

export async function saveDatabaseStateAsync(
  state: DatabaseState
): Promise<StorageWriteResult> {
  return enqueueStorageWrite(async () => {
    if (isIndexedDbAvailable()) {
      try {
        await idbSet(DB_STORAGE_KEY, state);
        removeLegacyLocalKeys([DB_STORAGE_KEY]);
        return { ok: true };
      } catch (err) {
        if (isQuotaExceededError(err)) {
          return {
            ok: false,
            quotaExceeded: true,
            error:
              'Device storage limit reached. Export a backup or remove very large attachments.',
          };
        }
      }
    }
    return saveDatabaseState(state);
  });
}

export async function inspectStorageBootstrap(): Promise<StorageBootstrapResult> {
  const localSettings = loadSettings();
  const localOptOut = isPlainOptOutSet();
  const localMindMapPrefs = loadPlainMindMapPrefs();

  if (isIndexedDbAvailable()) {
    try {
      const [idbVault, idbPlainDb, idbRawSettings, idbOptOut] = await Promise.all([
        idbGet<unknown>(ENCRYPTED_VAULT_KEY),
        idbGet<unknown>(DB_STORAGE_KEY),
        idbGet<Partial<AppSettings>>(SETTINGS_STORAGE_KEY),
        idbGet<string>(PLAIN_OPT_OUT_KEY),
      ]);

      let resolvedSettings = localSettings;
      if (idbRawSettings && typeof idbRawSettings === 'object') {
        const { settings, migrated } = normalizeSettingsRecord(idbRawSettings);
        resolvedSettings = settings;
        if (!isEncryptedEnvelope(idbVault)) {
          try {
            localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
          } catch {
            // Ignore localStorage mirror error
          }
          if (migrated) {
            await enqueueStorageWrite(() => idbSet(SETTINGS_STORAGE_KEY, settings)).catch(
              () => undefined
            );
          }
        }
      }

      const plainOptOut = idbOptOut === '1' || localOptOut;
      if (localOptOut && idbOptOut !== '1') {
        await enqueueStorageWrite(() => idbSet(PLAIN_OPT_OUT_KEY, '1')).catch(
          () => undefined
        );
      }

      if (isEncryptedEnvelope(idbVault)) {
        removeLegacyLocalKeys([
          ENCRYPTED_VAULT_KEY,
          DB_STORAGE_KEY,
          PLAIN_OPT_OUT_KEY,
          SETTINGS_STORAGE_KEY,
        ]);
        saveDisplayThemePref(resolvedSettings);
        return {
          vaultEncrypted: true,
          plainOptOut: false,
          initialDb: createEmptyDatabaseState(),
          settings: {
            ...DEFAULT_SETTINGS,
            themeMode: resolvedSettings.themeMode,
            accentColorHex: resolvedSettings.accentColorHex,
          },
          mindMapPrefs: { ...DEFAULT_MINDMAP_PREFS },
          usingIndexedDb: true,
        };
      }

      // One-time migration: legacy encrypted vault from localStorage -> IndexedDB
      try {
        const legacyVaultRaw = localStorage.getItem(ENCRYPTED_VAULT_KEY);
        if (legacyVaultRaw) {
          const parsedLegacyVault = JSON.parse(legacyVaultRaw) as unknown;
          if (isEncryptedEnvelope(parsedLegacyVault)) {
            await enqueueStorageWrite(async () => {
              await idbSet(ENCRYPTED_VAULT_KEY, parsedLegacyVault);
              await idbDelete(DB_STORAGE_KEY).catch(() => undefined);
            });
            removeLegacyLocalKeys([ENCRYPTED_VAULT_KEY, DB_STORAGE_KEY, PLAIN_OPT_OUT_KEY]);
            return {
              vaultEncrypted: true,
              plainOptOut: false,
              initialDb: createEmptyDatabaseState(),
              settings: {
                ...DEFAULT_SETTINGS,
                themeMode: resolvedSettings.themeMode,
                accentColorHex: resolvedSettings.accentColorHex,
              },
              mindMapPrefs: { ...DEFAULT_MINDMAP_PREFS },
              usingIndexedDb: true,
            };
          }
        }
      } catch {
        // Ignore malformed legacy vault
      }

      if (!idbRawSettings) {
        await enqueueStorageWrite(() => idbSet(SETTINGS_STORAGE_KEY, localSettings)).catch(
          () => undefined
        );
      }

      if (idbPlainDb && typeof idbPlainDb === 'object') {
        removeLegacyLocalKeys([DB_STORAGE_KEY]);
        return {
          vaultEncrypted: false,
          plainOptOut,
          initialDb: normalizeParsedDatabaseState(idbPlainDb),
          settings: resolvedSettings,
          mindMapPrefs: localMindMapPrefs,
          usingIndexedDb: true,
        };
      }

      // One-time migration: legacy plaintext DB from localStorage -> IndexedDB
      const legacyPlain = loadDatabaseState();
      if (
        legacyPlain.notes.length > 0 ||
        legacyPlain.notebooks.length > 0 ||
        legacyPlain.tags.length > 0 ||
        legacyPlain.history.length > 0
      ) {
        await enqueueStorageWrite(() => idbSet(DB_STORAGE_KEY, legacyPlain));
        removeLegacyLocalKeys([DB_STORAGE_KEY]);
      }

      return {
        vaultEncrypted: false,
        plainOptOut,
        initialDb: legacyPlain,
        settings: resolvedSettings,
        mindMapPrefs: localMindMapPrefs,
        usingIndexedDb: true,
      };
    } catch {
      // Fall back to localStorage below if IndexedDB fails to open
    }
  }

  const encrypted = hasEncryptedVault();
  return {
    vaultEncrypted: encrypted,
    plainOptOut: localOptOut,
    initialDb: encrypted ? createEmptyDatabaseState() : loadDatabaseState(),
    settings: encrypted
      ? {
          ...DEFAULT_SETTINGS,
          themeMode: localSettings.themeMode,
          accentColorHex: localSettings.accentColorHex,
        }
      : localSettings,
    mindMapPrefs: encrypted ? { ...DEFAULT_MINDMAP_PREFS } : localMindMapPrefs,
    usingIndexedDb: false,
  };
}

export interface EncryptedVaultExtras {
  vaultSettings?: AppSettings;
  mindMapPrefs?: MindMapPrefs;
}

function buildEncryptedVaultJson(
  state: DatabaseState,
  extras?: EncryptedVaultExtras
): string {
  const payload: Record<string, unknown> = { ...state };
  if (extras?.vaultSettings) {
    payload.vaultSettings = normalizeSettingsRecord(extras.vaultSettings).settings;
  }
  if (extras?.mindMapPrefs) {
    payload.mindMapPrefs = normalizeMindMapPrefs(extras.mindMapPrefs);
  }
  return JSON.stringify(payload);
}

export async function createEncryptedVault(
  state: DatabaseState,
  passphrase: string,
  extras?: EncryptedVaultExtras
): Promise<{ key: Uint8Array; saltBase64: string }> {
  const { envelope, key, saltBase64 } = await encryptWithPassphrase(
    buildEncryptedVaultJson(state, extras),
    passphrase
  );

  await enqueueStorageWrite(async () => {
    if (isIndexedDbAvailable()) {
      try {
        await idbSet(ENCRYPTED_VAULT_KEY, envelope);
        await idbDelete(DB_STORAGE_KEY).catch(() => undefined);
        await idbDelete(PLAIN_OPT_OUT_KEY).catch(() => undefined);
        removeLegacyLocalKeys([ENCRYPTED_VAULT_KEY, DB_STORAGE_KEY, PLAIN_OPT_OUT_KEY]);
        if (extras?.vaultSettings) {
          scrubPlaintextSecretsForEncryptedVault(extras.vaultSettings);
        }
        return;
      } catch (err) {
        if (isQuotaExceededError(err)) {
          throw new Error(
            'Device storage quota exceeded. Export a backup and remove large attachments before enabling encryption.'
          );
        }
      }
    }

    try {
      localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(envelope));
      localStorage.removeItem(DB_STORAGE_KEY);
      localStorage.removeItem(PLAIN_OPT_OUT_KEY);
      if (extras?.vaultSettings) {
        scrubPlaintextSecretsForEncryptedVault(extras.vaultSettings);
      }
    } catch (err) {
      if (isQuotaExceededError(err)) {
        throw new Error(
          'Browser storage quota exceeded. Export a backup and remove large attachments before enabling encryption.'
        );
      }
      throw new Error('Failed to store encrypted vault locally.');
    }
  });

  return { key, saltBase64 };
}

export async function loadEncryptedVault(
  passphrase: string
): Promise<{
  state: DatabaseState;
  vaultSettings: AppSettings;
  mindMapPrefs: MindMapPrefs;
  key: Uint8Array;
  saltBase64: string;
  needsMigrationReseal: boolean;
}> {
  let parsedEnvelope: unknown = null;

  if (isIndexedDbAvailable()) {
    try {
      parsedEnvelope = await idbGet<EncryptedEnvelope>(ENCRYPTED_VAULT_KEY);
    } catch {
      parsedEnvelope = null;
    }
  }

  if (!parsedEnvelope) {
    const raw = localStorage.getItem(ENCRYPTED_VAULT_KEY);
    if (!raw) {
      throw new Error('Encrypted vault not found.');
    }
    try {
      parsedEnvelope = JSON.parse(raw);
    } catch {
      throw new Error('Encrypted vault data is corrupted.');
    }
  }

  if (!isEncryptedEnvelope(parsedEnvelope)) {
    throw new Error('Encrypted vault format is invalid.');
  }

  let plaintext: string;
  let key: Uint8Array;
  let saltBase64: string;
  try {
    const decrypted = await decryptWithPassphrase(parsedEnvelope, passphrase);
    plaintext = decrypted.plaintext;
    key = decrypted.key;
    saltBase64 = decrypted.saltBase64;
  } catch {
    throw new Error('Incorrect master password.');
  }

  try {
    const parsedObj = JSON.parse(plaintext) as Record<string, unknown>;
    const state = normalizeParsedDatabaseState(parsedObj);

    let vaultSettings: AppSettings;
    let needsMigrationReseal = false;
    if (parsedObj.vaultSettings && typeof parsedObj.vaultSettings === 'object') {
      vaultSettings = normalizeSettingsRecord(
        parsedObj.vaultSettings as Partial<AppSettings>
      ).settings;
    } else {
      let legacyIdbSettings: Partial<AppSettings> | undefined;
      if (isIndexedDbAvailable()) {
        legacyIdbSettings = await idbGet<Partial<AppSettings>>(SETTINGS_STORAGE_KEY).catch(
          () => undefined
        );
      }
      vaultSettings =
        legacyIdbSettings && typeof legacyIdbSettings === 'object'
          ? normalizeSettingsRecord(legacyIdbSettings).settings
          : loadSettings();
      needsMigrationReseal = true;
    }

    if (!vaultSettings.privateSafePasscode && state.privateSafePasscode) {
      vaultSettings = { ...vaultSettings, privateSafePasscode: state.privateSafePasscode };
    } else if (vaultSettings.privateSafePasscode && !state.privateSafePasscode) {
      state.privateSafePasscode = vaultSettings.privateSafePasscode;
    }

    let mindMapPrefs: MindMapPrefs;
    if (parsedObj.mindMapPrefs && typeof parsedObj.mindMapPrefs === 'object') {
      mindMapPrefs = normalizeMindMapPrefs(parsedObj.mindMapPrefs);
    } else {
      mindMapPrefs = loadPlainMindMapPrefs();
      needsMigrationReseal = true;
    }

    let hasPlainResidual = false;
    try {
      hasPlainResidual = Boolean(
        localStorage.getItem(SETTINGS_STORAGE_KEY) ||
          localStorage.getItem(MINDMAP_OFFSETS_STORAGE_KEY) ||
          localStorage.getItem(MINDMAP_HIDDEN_FOLDERS_STORAGE_KEY) ||
          localStorage.getItem(MINDMAP_NAV_MODE_STORAGE_KEY)
      );
    } catch {
      hasPlainResidual = false;
    }
    if (needsMigrationReseal || hasPlainResidual) {
      scrubPlaintextSecretsForEncryptedVault(vaultSettings);
    }

    return {
      state,
      vaultSettings,
      mindMapPrefs,
      key,
      saltBase64,
      needsMigrationReseal,
    };
  } catch {
    throw new Error('Decrypted vault payload is invalid.');
  }
}

export function saveEncryptedVaultWithKey(
  state: DatabaseState,
  key: Uint8Array,
  saltBase64: string,
  extras?: EncryptedVaultExtras
): StorageWriteResult {
  try {
    const envelope = encryptTextWithKey(
      buildEncryptedVaultJson(state, extras),
      key,
      saltBase64,
      VAULT_PBKDF2_ITERATIONS
    );
    localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(envelope));
    localStorage.removeItem(DB_STORAGE_KEY);
    if (extras?.vaultSettings) {
      scrubPlaintextSecretsForEncryptedVault(extras.vaultSettings);
    }
    return { ok: true };
  } catch (err) {
    const quotaExceeded = isQuotaExceededError(err);
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? 'Encrypted vault exceeded browser storage quota. Export a backup or remove large attachments.'
        : 'Failed to save encrypted vault locally.',
    };
  }
}

export async function saveEncryptedVaultWithKeyAsync(
  state: DatabaseState,
  key: Uint8Array,
  saltBase64: string,
  extras?: EncryptedVaultExtras
): Promise<StorageWriteResult> {
  return enqueueStorageWrite(async () => {
    let envelope: EncryptedEnvelope;
    try {
      envelope = encryptTextWithKey(
        buildEncryptedVaultJson(state, extras),
        key,
        saltBase64,
        VAULT_PBKDF2_ITERATIONS
      );
    } catch {
      return {
        ok: false,
        error: 'Failed to encrypt vault locally.',
      };
    }

    if (isIndexedDbAvailable()) {
      try {
        await idbSet(ENCRYPTED_VAULT_KEY, envelope);
        await idbDelete(DB_STORAGE_KEY).catch(() => undefined);
        removeLegacyLocalKeys([ENCRYPTED_VAULT_KEY, DB_STORAGE_KEY]);
        if (extras?.vaultSettings) {
          scrubPlaintextSecretsForEncryptedVault(extras.vaultSettings);
        }
        return { ok: true };
      } catch (err) {
        if (isQuotaExceededError(err)) {
          return {
            ok: false,
            quotaExceeded: true,
            error:
              'Encrypted vault exceeded device storage limit. Export a backup or remove large attachments.',
          };
        }
      }
    }

    try {
      localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(envelope));
      localStorage.removeItem(DB_STORAGE_KEY);
      if (extras?.vaultSettings) {
        scrubPlaintextSecretsForEncryptedVault(extras.vaultSettings);
      }
      return { ok: true };
    } catch (err) {
      const quotaExceeded = isQuotaExceededError(err);
      return {
        ok: false,
        quotaExceeded,
        error: quotaExceeded
          ? 'Encrypted vault exceeded browser storage quota. Export a backup or remove large attachments.'
          : 'Failed to save encrypted vault locally.',
      };
    }
  });
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const { settings, migrated } = normalizeSettingsRecord(
        JSON.parse(raw) as Partial<AppSettings>
      );
      if (migrated && !hasEncryptedVault()) {
        saveSettings(settings);
      }
      return settings;
    }
  } catch {
    // Fallback
  }
  return loadDisplayThemeFallback();
}

export function saveSettings(settings: AppSettings): StorageWriteResult {
  const { settings: normalized } = normalizeSettingsRecord(settings);
  if (isIndexedDbAvailable()) {
    void enqueueStorageWrite(async () => {
      try {
        await idbSet(SETTINGS_STORAGE_KEY, normalized);
      } catch {
        // Ignore IndexedDB settings mirror error
      }
    });
  }
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
    return { ok: true };
  } catch (err) {
    const quotaExceeded = isQuotaExceededError(err);
    return {
      ok: false,
      quotaExceeded,
      error: quotaExceeded
        ? 'Storage quota exceeded while saving settings.'
        : 'Failed to save settings.',
    };
  }
}

export function sortNotesList(notes: Note[], sortOrder: NoteSortOrder): Note[] {
  return [...notes].sort((a, b) => {
    if (a.isPinned !== b.isPinned) {
      return a.isPinned ? -1 : 1;
    }
    const dir = sortOrder.direction === 'ASCENDING' ? 1 : -1;
    if (sortOrder.criteria === 'TITLE') {
      return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' }) * dir;
    }
    if (sortOrder.criteria === 'DATE_CREATED') {
      return (a.createdTimestamp - b.createdTimestamp) * dir;
    }
    return (a.updatedTimestamp - b.updatedTimestamp) * dir;
  });
}

export function purgeOldTrashFromState(state: DatabaseState, daysOld = 30): DatabaseState {
  const cutoff = Date.now() - daysOld * 24 * 60 * 60 * 1000;
  const keptNotes = state.notes.filter(
    (n) => !(n.isInTrash && n.trashedTimestamp > 0 && n.trashedTimestamp < cutoff)
  );
  if (keptNotes.length === state.notes.length) return state;
  const keptIds = new Set(keptNotes.map((n) => n.id));
  return {
    ...state,
    notes: keptNotes,
    history: state.history.filter((h) => keptIds.has(h.noteId)),
  };
}

export function compactAttachmentsForHistory(attachmentsJson?: string | null): string {
  if (!attachmentsJson || !attachmentsJson.trim()) return '[]';
  try {
    const parsed = JSON.parse(attachmentsJson);
    if (!Array.isArray(parsed)) return '[]';
    const compacted = parsed.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const att = item as NoteAttachment;
      if (
        typeof att.uriOrPath === 'string' &&
        att.uriOrPath.startsWith('data:') &&
        att.uriOrPath.length > MAX_HISTORY_DATA_URI_LENGTH
      ) {
        return { ...att, uriOrPath: '' };
      }
      return att;
    });
    return JSON.stringify(compacted);
  } catch {
    return attachmentsJson;
  }
}

export function rehydrateHistoryAttachments(
  historyAttachmentsJson?: string | null,
  currentAttachmentsJson?: string | null
): string {
  if (!historyAttachmentsJson || !historyAttachmentsJson.trim()) return '[]';
  try {
    const histParsed = JSON.parse(historyAttachmentsJson);
    if (!Array.isArray(histParsed)) return '[]';
    const uriById = new Map<string, string>();
    try {
      const curParsed = JSON.parse(currentAttachmentsJson || '[]');
      if (Array.isArray(curParsed)) {
        curParsed.forEach((item) => {
          if (item && typeof item === 'object') {
            const att = item as Partial<NoteAttachment>;
            if (typeof att.id === 'string' && typeof att.uriOrPath === 'string' && att.uriOrPath) {
              uriById.set(att.id, att.uriOrPath);
            }
          }
        });
      }
    } catch {
      // Ignore current attachment parse errors
    }

    const hydrated = histParsed.map((item) => {
      if (!item || typeof item !== 'object') return item;
      const att = item as NoteAttachment;
      if (!att.uriOrPath && typeof att.id === 'string' && uriById.has(att.id)) {
        return { ...att, uriOrPath: uriById.get(att.id)! };
      }
      return att;
    });
    return JSON.stringify(hydrated);
  } catch {
    return historyAttachmentsJson;
  }
}

export function compactBlocksForHistory(blocksJson?: string | null): string | null {
  if (!blocksJson || !blocksJson.trim()) return null;
  try {
    const parsed = JSON.parse(blocksJson);
    if (!Array.isArray(parsed)) return null;
    const compacted = parsed.map((blk) => {
      if (!blk || typeof blk !== 'object') return blk;
      const block = blk as NoteBlock;
      if (
        block.kind === 'ATTACHMENT' &&
        block.attachment &&
        typeof block.attachment.uriOrPath === 'string' &&
        block.attachment.uriOrPath.startsWith('data:') &&
        block.attachment.uriOrPath.length > MAX_HISTORY_DATA_URI_LENGTH
      ) {
        return {
          ...block,
          attachment: { ...block.attachment, uriOrPath: '' },
        };
      }
      return block;
    });
    return JSON.stringify(compacted);
  } catch {
    return blocksJson;
  }
}

export function rehydrateHistoryBlocks(
  historyBlocksJson?: string | null,
  currentBlocksJson?: string | null,
  currentAttachmentsJson?: string | null
): string | null {
  if (!historyBlocksJson || !historyBlocksJson.trim()) return null;
  try {
    const histParsed = JSON.parse(historyBlocksJson);
    if (!Array.isArray(histParsed)) return null;
    const uriById = new Map<string, string>();
    try {
      const curAtts = JSON.parse(currentAttachmentsJson || '[]');
      if (Array.isArray(curAtts)) {
        curAtts.forEach((item) => {
          if (item && typeof item === 'object') {
            const att = item as Partial<NoteAttachment>;
            if (typeof att.id === 'string' && typeof att.uriOrPath === 'string' && att.uriOrPath) {
              uriById.set(att.id, att.uriOrPath);
            }
          }
        });
      }
      const curBlocks = JSON.parse(currentBlocksJson || '[]');
      if (Array.isArray(curBlocks)) {
        curBlocks.forEach((blk) => {
          if (blk && typeof blk === 'object' && (blk as NoteBlock).kind === 'ATTACHMENT') {
            const att = (blk as Extract<NoteBlock, { kind: 'ATTACHMENT' }>).attachment;
            if (att && typeof att.id === 'string' && typeof att.uriOrPath === 'string' && att.uriOrPath) {
              uriById.set(att.id, att.uriOrPath);
            }
          }
        });
      }
    } catch {
      // Ignore current block parse errors
    }

    const hydrated = histParsed.map((blk) => {
      if (!blk || typeof blk !== 'object') return blk;
      const block = blk as NoteBlock;
      if (
        block.kind === 'ATTACHMENT' &&
        block.attachment &&
        !block.attachment.uriOrPath &&
        typeof block.attachment.id === 'string' &&
        uriById.has(block.attachment.id)
      ) {
        return {
          ...block,
          attachment: {
            ...block.attachment,
            uriOrPath: uriById.get(block.attachment.id)!,
          },
        };
      }
      return block;
    });
    return JSON.stringify(hydrated);
  } catch {
    return historyBlocksJson;
  }
}

export function appendHistorySnapshot(
  state: DatabaseState,
  note: Note,
  summary = 'Version snapshot'
): DatabaseState {
  if (!note.id) return state;
  const compactedAttachments = compactAttachmentsForHistory(note.attachmentsJson);
  const compactedBlocks = compactBlocksForHistory(note.blocksJson);
  const nextSketch = note.sketchPath ?? null;
  const nextSmartCard = note.smartCardMetaJson ?? null;
  const nextTableData = note.tableDataJson ?? null;
  const nextCodeBlocks = note.codeBlocksJson ?? null;

  const existing = state.history
    .filter((h) => h.noteId === note.id)
    .sort((a, b) => b.timestamp - a.timestamp);
  const latest = existing[0];
  if (
    latest &&
    latest.title === note.title &&
    latest.content === note.content &&
    latest.checklistJson === note.checklistJson &&
    latest.tagsCsv === note.tagsCsv &&
    latest.attachmentsJson === compactedAttachments &&
    (latest.sketchPath ?? null) === nextSketch &&
    (latest.smartCardMetaJson ?? null) === nextSmartCard &&
    (latest.tableDataJson ?? null) === nextTableData &&
    (latest.codeBlocksJson ?? null) === nextCodeBlocks &&
    (latest.blocksJson ?? null) === compactedBlocks
  ) {
    return state;
  }

  const snapshotId = state.nextId;
  const snapshot: NoteHistory = {
    id: snapshotId,
    noteId: note.id,
    timestamp: Date.now(),
    title: note.title,
    content: note.content,
    checklistJson: note.checklistJson,
    attachmentsJson: compactedAttachments,
    sketchPath: nextSketch,
    smartCardMetaJson: nextSmartCard,
    tableDataJson: nextTableData,
    codeBlocksJson: nextCodeBlocks,
    blocksJson: compactedBlocks,
    tagsCsv: note.tagsCsv,
    colorHex: note.colorHex,
    fontName: note.fontName,
    fontSizeSp: note.fontSizeSp,
    changeSummary: summary,
  };

  let nextHistory = [snapshot, ...state.history];
  const noteHistories = nextHistory
    .filter((h) => h.noteId === note.id)
    .sort((a, b) => b.timestamp - a.timestamp);
  if (noteHistories.length > MAX_HISTORY_PER_NOTE) {
    const dropIds = new Set(
      noteHistories.slice(MAX_HISTORY_PER_NOTE).map((h) => h.id)
    );
    nextHistory = nextHistory.filter((h) => !dropIds.has(h.id));
  }

  return {
    ...state,
    history: nextHistory,
    nextId: snapshotId + 1,
  };
}

export function deleteNotebooksBatchWithActionInState(
  state: DatabaseState,
  notebookIds: number[],
  action: DeleteNotebookAction,
  targetNotebookId: number | null = null,
  targetNotebookName = 'Uncategorized'
): DatabaseState {
  const deleteSet = new Set(notebookIds);
  if (deleteSet.size === 0) return state;

  const safeTargetId =
    action === 'MOVE_TO_OTHER_NOTEBOOK' &&
    targetNotebookId !== null &&
    !deleteSet.has(targetNotebookId)
      ? targetNotebookId
      : null;
  const targetNotebook =
    safeTargetId !== null
      ? state.notebooks.find((nb) => nb.id === safeTargetId)
      : undefined;
  const safeTargetName = targetNotebook
    ? targetNotebook.name
    : safeTargetId !== null
    ? targetNotebookName
    : 'Uncategorized';
  const now = Date.now();

  const updatedNotes = state.notes.map((note) => {
    if (note.notebookId === null || !deleteSet.has(note.notebookId)) return note;
    if (action === 'MOVE_TO_OTHER_NOTEBOOK' && safeTargetId !== null) {
      return {
        ...note,
        notebookId: safeTargetId,
        notebookName: safeTargetName,
        colorHex: targetNotebook ? targetNotebook.colorHex : note.colorHex,
      };
    }
    if (action === 'MOVE_TO_TRASH') {
      return { ...note, isInTrash: true, isPinned: false, trashedTimestamp: now };
    }
    return {
      ...note,
      notebookId: null,
      notebookName: 'Uncategorized',
      colorHex: '#FFFFFF',
    };
  });

  return {
    ...state,
    notes: updatedNotes,
    notebooks: state.notebooks.filter((nb) => !deleteSet.has(nb.id)),
  };
}

export function deleteNotebookWithActionInState(
  state: DatabaseState,
  notebookId: number,
  action: DeleteNotebookAction,
  targetNotebookId: number | null = null,
  targetNotebookName = 'Uncategorized'
): DatabaseState {
  return deleteNotebooksBatchWithActionInState(
    state,
    [notebookId],
    action,
    targetNotebookId,
    targetNotebookName
  );
}
