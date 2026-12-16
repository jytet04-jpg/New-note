import {
  AppSettings,
  DeleteNotebookAction,
  Note,
  Notebook,
  NoteHistory,
  NoteSortOrder,
  Tag,
} from '../types/models';
import {
  decryptWithPassphrase,
  encryptTextWithKey,
  encryptWithPassphrase,
  isEncryptedEnvelope,
  VAULT_PBKDF2_ITERATIONS,
} from './cryptoService';

const DB_STORAGE_KEY = 'ls_notes_database_v1';
const ENCRYPTED_VAULT_KEY = 'ls_notes_encrypted_vault_v1';
const PLAIN_OPT_OUT_KEY = 'ls_notes_plain_opt_out_v1';
const SETTINGS_STORAGE_KEY = 'ls_notes_settings_v1';

export interface DatabaseState {
  notes: Note[];
  notebooks: Notebook[];
  tags: Tag[];
  history: NoteHistory[];
  nextId: number;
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

export function createEmptyDatabaseState(): DatabaseState {
  return {
    notes: [],
    notebooks: [],
    tags: [],
    history: [],
    nextId: 1,
  };
}

function normalizeParsedDatabaseState(parsed: unknown): DatabaseState {
  if (!parsed || typeof parsed !== 'object') {
    return createEmptyDatabaseState();
  }
  const candidate = parsed as Partial<DatabaseState>;
  return {
    notes: Array.isArray(candidate.notes) ? candidate.notes : [],
    notebooks: Array.isArray(candidate.notebooks) ? candidate.notebooks : [],
    tags: Array.isArray(candidate.tags) ? candidate.tags : [],
    history: Array.isArray(candidate.history) ? candidate.history : [],
    nextId: typeof candidate.nextId === 'number' ? candidate.nextId : 1,
  };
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

export function saveDatabaseState(state: DatabaseState): void {
  try {
    localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota issues safely
  }
}

export async function createEncryptedVault(
  state: DatabaseState,
  passphrase: string
): Promise<{ key: Uint8Array; saltBase64: string }> {
  const { envelope, key, saltBase64 } = await encryptWithPassphrase(
    JSON.stringify(state),
    passphrase
  );
  localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(envelope));
  localStorage.removeItem(DB_STORAGE_KEY);
  localStorage.removeItem(PLAIN_OPT_OUT_KEY);
  return { key, saltBase64 };
}

export async function loadEncryptedVault(
  passphrase: string
): Promise<{ state: DatabaseState; key: Uint8Array; saltBase64: string }> {
  const raw = localStorage.getItem(ENCRYPTED_VAULT_KEY);
  if (!raw) {
    throw new Error('Encrypted vault not found.');
  }
  let parsedEnvelope: unknown;
  try {
    parsedEnvelope = JSON.parse(raw);
  } catch {
    throw new Error('Encrypted vault data is corrupted.');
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
    const state = normalizeParsedDatabaseState(JSON.parse(plaintext));
    return { state, key, saltBase64 };
  } catch {
    throw new Error('Decrypted vault payload is invalid.');
  }
}

export function saveEncryptedVaultWithKey(
  state: DatabaseState,
  key: Uint8Array,
  saltBase64: string
): void {
  try {
    const envelope = encryptTextWithKey(
      JSON.stringify(state),
      key,
      saltBase64,
      VAULT_PBKDF2_ITERATIONS
    );
    localStorage.setItem(ENCRYPTED_VAULT_KEY, JSON.stringify(envelope));
    localStorage.removeItem(DB_STORAGE_KEY);
  } catch {
    // Ignore storage quota issues safely
  }
}

export function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
    }
  } catch {
    // Fallback
  }
  return DEFAULT_SETTINGS;
}

export function saveSettings(settings: AppSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota issues safely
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

export function appendHistorySnapshot(
  state: DatabaseState,
  note: Note,
  summary = 'Version snapshot'
): DatabaseState {
  if (!note.id) return state;
  const existing = state.history
    .filter((h) => h.noteId === note.id)
    .sort((a, b) => b.timestamp - a.timestamp);
  const latest = existing[0];
  if (
    latest &&
    latest.title === note.title &&
    latest.content === note.content &&
    latest.checklistJson === note.checklistJson &&
    latest.tagsCsv === note.tagsCsv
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
    attachmentsJson: note.attachmentsJson,
    tagsCsv: note.tagsCsv,
    colorHex: note.colorHex,
    fontName: note.fontName,
    fontSizeSp: note.fontSizeSp,
    changeSummary: summary,
  };

  return {
    ...state,
    history: [snapshot, ...state.history],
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
