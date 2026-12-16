import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  AppSettings,
  DeleteNotebookAction,
  FilterState,
  NavSection,
  Note,
  Notebook,
  NoteHistory,
  NoteSortOrder,
  NoteType,
  Tag,
} from '../types/models';
import {
  appendHistorySnapshot,
  createEmptyDatabaseState,
  createEncryptedVault,
  DatabaseState,
  deleteNotebooksBatchWithActionInState,
  deleteNotebookWithActionInState,
  hasEncryptedVault,
  isPlainOptOutSet,
  loadDatabaseState,
  loadEncryptedVault,
  loadSettings,
  purgeOldTrashFromState,
  saveDatabaseState,
  saveEncryptedVaultWithKey,
  saveSettings,
  setPlainOptOut,
  sortNotesList,
} from '../services/notesRepository';
import {
  decryptTextWithKey,
  decryptWithPassphrase,
  encryptE2eeWorkspace,
  encryptE2eeWorkspaceWithKey,
  isE2eeWorkspaceEnvelope,
} from '../services/cryptoService';
import {
  buildMigrationSampleMarkdown,
  ParsedImportBundle,
  parseContentToImportBundle,
} from '../services/importService';
import { buildSampleMindMapData } from '../utils/mindMapLayout';
import {
  fetchLanMode,
  getCapacitorLanPlugin,
  LanStatus,
  loginLan,
  logoutLan,
  pullLanWorkspace,
  pushLanWorkspace,
  revokeAllLanSessions,
  SharedLanWorkspace,
  startLanServer,
  stopLanServer,
  updateLanPassword,
} from '../services/lanShareService';
import { pickNextNotebookColor } from '../constants/theme';

export type VaultMode = 'checking' | 'setup' | 'locked' | 'unlocked';

function hydrateDatabaseState(raw: DatabaseState): DatabaseState {
  const loaded = purgeOldTrashFromState(raw, 30);
  if (loaded.notebooks.length === 0 || loaded.notes.length === 0) {
    return loaded;
  }
  const nbById = new Map<number, Notebook>();
  loaded.notebooks.forEach((nb) => nbById.set(nb.id, nb));
  let changed = false;
  const syncedNotes = loaded.notes.map((n) => {
    if (n.notebookId !== null) {
      const nb = nbById.get(n.notebookId);
      if (nb && nb.colorHex && n.colorHex !== nb.colorHex) {
        changed = true;
        return { ...n, colorHex: nb.colorHex, notebookName: nb.name };
      }
    }
    return n;
  });
  return changed ? { ...loaded, notes: syncedNotes } : loaded;
}

interface NotesContextValue {
  settings: AppSettings;
  isDarkTheme: boolean;
  currentSection: NavSection;
  filterState: FilterState;
  isPrivateSafeUnlocked: boolean;
  allNotebooks: Notebook[];
  allTags: Tag[];
  rawNotes: Note[];
  filteredNotes: Note[];
  pinnedNotes: Note[];
  recentNotes: Note[];
  privateNotes: Note[];
  trashNotes: Note[];
  archivedNotes: Note[];
  toastMessage: string | null;
  dismissToast: () => void;
  emitToast: (message: string) => void;
  selectSection: (section: NavSection) => void;
  goBackSection: () => boolean;
  registerBackHandler: (handler: () => boolean) => () => void;
  invokeRegisteredBackHandler: () => boolean;
  updateSearchQuery: (query: string) => void;
  setNotebookFilter: (notebookId: number | null) => void;
  setTagFilter: (tag: string | null) => void;
  setTypeFilter: (type: NoteType | null) => void;
  setSortOrder: (sortOrder: NoteSortOrder) => void;
  toggleViewMode: () => void;
  getNoteById: (id: number) => Note | undefined;
  saveNote: (note: Partial<Note> & { id?: number }) => number;
  togglePinNote: (noteId: number) => void;
  toggleFavoriteNote: (noteId: number) => void;
  moveNoteToTrash: (noteId: number) => void;
  moveNotesToTrash: (noteIds: number[]) => void;
  restoreNoteFromTrash: (noteId: number) => void;
  deleteNotePermanently: (noteId: number) => void;
  emptyTrash: () => void;
  duplicateNote: (noteId: number) => void;
  toggleArchiveNote: (noteId: number) => void;
  archiveNote: (noteId: number) => void;
  unarchiveNote: (noteId: number) => void;
  setNotePrivacy: (noteId: number, isPrivate: boolean) => void;
  createNotebook: (name: string, colorHex?: string) => number;
  renameNotebook: (notebook: Notebook, newName: string, newColorHex: string) => void;
  moveNotebookUp: (notebook: Notebook) => void;
  moveNotebookDown: (notebook: Notebook) => void;
  deleteNotebookWithAction: (
    notebookId: number,
    action: DeleteNotebookAction,
    targetNotebookId?: number | null,
    targetNotebookName?: string
  ) => void;
  deleteNotebooksWithAction: (
    notebookIds: number[],
    action: DeleteNotebookAction,
    targetNotebookId?: number | null,
    targetNotebookName?: string
  ) => void;
  deleteNotebook: (notebook: Notebook) => void;
  createTag: (name: string, colorHex: string) => void;
  deleteTag: (tagId: number) => void;
  deleteTags: (tagIds: number[]) => void;
  updateSettings: (newSettings: AppSettings) => void;
  setPrivateSafePasscode: (passcode: string) => void;
  unlockPrivateSafe: (passcode: string) => boolean;
  lockPrivateSafe: () => void;
  getHistoryForNote: (noteId: number) => NoteHistory[];
  revertNoteToHistory: (noteId: number, historyId: number) => Note | null;
  saveManualHistorySnapshot: (note: Partial<Note> & { id: number }, summary?: string) => void;
  importFiles: (files: FileList | File[], targetNotebookName?: string) => Promise<number>;
  importLocalNotes: (sourceType: string, targetNotebookName: string, count: number) => number;
  restoreFullBackupJson: (jsonString: string) => number;
  seedSampleMindMapWorkspace: () => void;
  linkNotes: (noteIdA: number, noteIdB: number) => void;
  unlinkNotes: (noteIdA: number, noteIdB: number) => void;
  moveNoteToNotebook: (noteId: number, notebookId: number | null) => void;
  addSubItemToNote: (noteId: number, text: string) => void;
  lanModeReady: boolean;
  isLanClient: boolean;
  lanClientUnlocked: boolean;
  lanStatus: LanStatus | null;
  lanAuthenticated: boolean;
  lanLastSyncedAt: number | null;
  refreshLanStatus: () => Promise<void>;
  unlockLanClient: (password: string) => Promise<void>;
  lockLanClient: () => Promise<void>;
  unlockHostLanControls: (password: string) => Promise<void>;
  startHostLanServer: (password: string, port: number) => Promise<void>;
  stopHostLanServer: () => Promise<void>;
  changeHostLanPassword: (newPassword: string) => Promise<void>;
  revokeAllLanClients: () => Promise<void>;
  syncLanNow: () => Promise<void>;
  vaultMode: VaultMode;
  vaultEncrypted: boolean;
  existingPlaintextCount: number;
  unlockVault: (password: string) => Promise<void>;
  setupVaultEncryption: (password: string) => Promise<void>;
  changeVaultPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  skipVaultSetup: () => void;
  lockVaultNow: () => void;
}

const NotesContext = createContext<NotesContextValue | null>(null);

export function NotesProvider({ children }: { children: React.ReactNode }) {
  const [vaultEncrypted, setVaultEncrypted] = useState<boolean>(() => hasEncryptedVault());
  const [vaultMode, setVaultMode] = useState<VaultMode>('checking');
  const vaultKeyRef = useRef<{ key: Uint8Array; saltBase64: string } | null>(null);
  const vaultEncryptedRef = useRef<boolean>(vaultEncrypted);
  vaultEncryptedRef.current = vaultEncrypted;
  const vaultModeRef = useRef<VaultMode>(vaultMode);
  vaultModeRef.current = vaultMode;

  const [db, setDb] = useState<DatabaseState>(() => {
    if (hasEncryptedVault()) {
      return createEmptyDatabaseState();
    }
    return hydrateDatabaseState(loadDatabaseState());
  });
  const nextIdRef = useRef<number>(db.nextId);
  useEffect(() => {
    if (db.nextId > nextIdRef.current) {
      nextIdRef.current = db.nextId;
    }
  }, [db.nextId]);
  const [settings, setSettings] = useState<AppSettings>(() => loadSettings());
  const [currentSection, setCurrentSection] = useState<NavSection>('ALL_NOTES');
  const [filterState, setFilterState] = useState<FilterState>(() => ({
    searchQuery: '',
    selectedNotebookId: null,
    selectedTag: null,
    selectedType: null,
    viewMode: loadSettings().defaultNoteViewMode,
    sortOrder: { criteria: 'LAST_MODIFIED', direction: 'DESCENDING' },
  }));
  const [isPrivateSafeUnlocked, setIsPrivateSafeUnlocked] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  // Local Network (LAN) sharing & E2EE state (tokens & derived keys strictly kept in memory only)
  const [lanModeReady, setLanModeReady] = useState(() => Boolean(getCapacitorLanPlugin()));
  const [isLanClient, setIsLanClient] = useState(false);
  const [lanClientUnlocked, setLanClientUnlocked] = useState(false);
  const [lanStatus, setLanStatus] = useState<LanStatus | null>(null);
  const [lanToken, setLanToken] = useState<string | null>(null);
  const [lanLastSyncedAt, setLanLastSyncedAt] = useState<number | null>(null);
  const lastLanVersionRef = useRef<number>(0);
  const skipNextLanPushRef = useRef<boolean>(false);
  const lanE2eePassphraseRef = useRef<string | null>(null);
  const lanE2eeKeyRef = useRef<{ key: Uint8Array; saltBase64: string } | null>(null);
  const dbRef = useRef<DatabaseState>(db);
  dbRef.current = db;
  const sectionHistoryRef = useRef<NavSection[]>([]);
  const currentSectionRef = useRef<NavSection>(currentSection);
  currentSectionRef.current = currentSection;
  const backHandlersRef = useRef<Array<{ id: number; handler: () => boolean }>>([]);
  const backHandlerSeqRef = useRef<number>(1);
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  // Resolve initial local vault lock/setup state once LAN role is determined
  useEffect(() => {
    if (!lanModeReady) return;
    if (isLanClient) {
      setVaultMode('unlocked');
      return;
    }
    if (vaultKeyRef.current) {
      setVaultEncrypted(true);
      setVaultMode('unlocked');
      return;
    }
    if (hasEncryptedVault()) {
      setVaultEncrypted(true);
      setVaultMode('locked');
      return;
    }
    if (isPlainOptOutSet()) {
      setVaultEncrypted(false);
      setVaultMode('unlocked');
      return;
    }
    setVaultEncrypted(false);
    setVaultMode('setup');
  }, [lanModeReady, isLanClient]);

  const flushLocalPersistence = useCallback(() => {
    if (!lanModeReady || isLanClient || vaultModeRef.current !== 'unlocked') {
      return;
    }
    if (vaultEncryptedRef.current) {
      if (vaultKeyRef.current) {
        saveEncryptedVaultWithKey(
          dbRef.current,
          vaultKeyRef.current.key,
          vaultKeyRef.current.saltBase64
        );
      }
      return;
    }
    saveDatabaseState(dbRef.current);
  }, [lanModeReady, isLanClient]);

  // Persist database state locally ONLY on host when unlocked (encrypted vault or explicit plaintext opt-out)
  useEffect(() => {
    if (!lanModeReady || isLanClient || vaultMode !== 'unlocked') return;
    if (vaultEncrypted) {
      if (!vaultKeyRef.current) return;
      const timer = window.setTimeout(() => {
        if (vaultKeyRef.current) {
          saveEncryptedVaultWithKey(
            dbRef.current,
            vaultKeyRef.current.key,
            vaultKeyRef.current.saltBase64
          );
        }
      }, 150);
      return () => window.clearTimeout(timer);
    }
    saveDatabaseState(db);
  }, [db, lanModeReady, isLanClient, vaultMode, vaultEncrypted]);

  // Flush pending encrypted vault save before tab hides/unloads
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushLocalPersistence();
      }
    };
    window.addEventListener('pagehide', flushLocalPersistence);
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.removeEventListener('pagehide', flushLocalPersistence);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [flushLocalPersistence]);

  // Listen to OS color scheme
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isDarkTheme = useMemo(() => {
    if (settings.themeMode === 'DARK') return true;
    if (settings.themeMode === 'LIGHT') return false;
    return systemPrefersDark;
  }, [settings.themeMode, systemPrefersDark]);

  // Apply .dark class and accent CSS variable on root
  useEffect(() => {
    const root = document.documentElement;
    if (isDarkTheme) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    root.style.setProperty('--ls-accent', settings.accentColorHex || '#7C4DFF');
  }, [isDarkTheme, settings.accentColorHex]);

  // PrivateSafe auto-lock timer
  useEffect(() => {
    if (!isPrivateSafeUnlocked) return;
    const minutes = Math.max(1, settings.autoLockMinutes || 1);
    const timeoutMs = minutes * 60 * 1000;
    let timer = window.setTimeout(() => {
      setIsPrivateSafeUnlocked(false);
    }, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setIsPrivateSafeUnlocked(false);
      }, timeoutMs);
    };

    window.addEventListener('pointerdown', resetTimer);
    window.addEventListener('keydown', resetTimer);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', resetTimer);
      window.removeEventListener('keydown', resetTimer);
    };
  }, [isPrivateSafeUnlocked, settings.autoLockMinutes]);

  const emitToast = useCallback((message: string) => {
    setToastMessage(message);
  }, []);

  const dismissToast = useCallback(() => {
    setToastMessage(null);
  }, []);

  useEffect(() => {
    if (!toastMessage) return;
    const id = window.setTimeout(() => setToastMessage(null), 3200);
    return () => window.clearTimeout(id);
  }, [toastMessage]);

  const selectSection = useCallback((nextSection: NavSection) => {
    const cur = currentSectionRef.current;
    if (cur === nextSection) return;
    const hist = sectionHistoryRef.current;
    if (hist[hist.length - 1] !== cur) {
      hist.push(cur);
      if (hist.length > 25) {
        hist.shift();
      }
    }
    setCurrentSection(nextSection);
  }, []);

  const goBackSection = useCallback((): boolean => {
    const hist = sectionHistoryRef.current;
    while (hist.length > 0) {
      const prev = hist.pop()!;
      if (prev !== currentSectionRef.current) {
        setCurrentSection(prev);
        return true;
      }
    }
    if (currentSectionRef.current !== 'ALL_NOTES') {
      setCurrentSection('ALL_NOTES');
      return true;
    }
    return false;
  }, []);

  const registerBackHandler = useCallback((handler: () => boolean) => {
    const id = backHandlerSeqRef.current++;
    backHandlersRef.current.push({ id, handler });
    return () => {
      backHandlersRef.current = backHandlersRef.current.filter((item) => item.id !== id);
    };
  }, []);

  const invokeRegisteredBackHandler = useCallback((): boolean => {
    const handlers = backHandlersRef.current;
    for (let i = handlers.length - 1; i >= 0; i--) {
      try {
        if (handlers[i].handler()) {
          return true;
        }
      } catch {
        // Ignore handler errors
      }
    }
    return false;
  }, []);

  const allNotebooks = useMemo(
    () =>
      [...db.notebooks].sort((a, b) =>
        a.orderIndex !== b.orderIndex ? a.orderIndex - b.orderIndex : a.name.localeCompare(b.name)
      ),
    [db.notebooks]
  );

  const allTags = useMemo(
    () => [...db.tags].sort((a, b) => a.name.localeCompare(b.name)),
    [db.tags]
  );

  const rawNotes = useMemo(
    () =>
      sortNotesList(
        db.notes.filter((n) => !n.isInTrash && !n.isPrivate && !n.isArchived),
        { criteria: 'LAST_MODIFIED', direction: 'DESCENDING' }
      ),
    [db.notes]
  );

  const filteredNotes = useMemo(() => {
    const q = filterState.searchQuery.trim().toLowerCase();
    const filtered = rawNotes.filter((note) => {
      const matchesQuery =
        !q ||
        note.title.toLowerCase().includes(q) ||
        note.content.toLowerCase().includes(q) ||
        note.tagsCsv.toLowerCase().includes(q) ||
        note.notebookName.toLowerCase().includes(q);
      const matchesNotebook =
        filterState.selectedNotebookId === null ||
        note.notebookId === filterState.selectedNotebookId;
      const matchesTag =
        filterState.selectedTag === null ||
        note.tagsCsv
          .split(',')
          .map((t) => t.trim().toLowerCase())
          .includes(filterState.selectedTag.toLowerCase());
      const matchesType =
        filterState.selectedType === null || note.type === filterState.selectedType;
      return matchesQuery && matchesNotebook && matchesTag && matchesType;
    });
    return sortNotesList(filtered, filterState.sortOrder);
  }, [rawNotes, filterState]);

  const pinnedNotes = useMemo(
    () =>
      db.notes
        .filter((n) => !n.isInTrash && !n.isPrivate && !n.isArchived && n.isPinned)
        .sort((a, b) => b.updatedTimestamp - a.updatedTimestamp),
    [db.notes]
  );

  const recentNotes = useMemo(
    () =>
      db.notes
        .filter((n) => !n.isInTrash && !n.isPrivate && !n.isArchived)
        .sort((a, b) => b.updatedTimestamp - a.updatedTimestamp)
        .slice(0, 10),
    [db.notes]
  );

  const privateNotes = useMemo(
    () =>
      sortNotesList(
        db.notes.filter((n) => !n.isInTrash && n.isPrivate),
        { criteria: 'LAST_MODIFIED', direction: 'DESCENDING' }
      ),
    [db.notes]
  );

  const trashNotes = useMemo(
    () =>
      db.notes
        .filter((n) => n.isInTrash)
        .sort((a, b) => b.trashedTimestamp - a.trashedTimestamp),
    [db.notes]
  );

  const archivedNotes = useMemo(
    () =>
      db.notes
        .filter((n) => !n.isInTrash && !n.isPrivate && n.isArchived)
        .sort((a, b) => b.updatedTimestamp - a.updatedTimestamp),
    [db.notes]
  );

  const getNoteById = useCallback(
    (id: number) => db.notes.find((n) => n.id === id),
    [db.notes]
  );

  const saveNote = useCallback((noteInput: Partial<Note> & { id?: number }): number => {
    const isCreating = !noteInput.id || noteInput.id === 0;
    const allocatedId = isCreating ? nextIdRef.current++ : (noteInput.id as number);
    setDb((prev) => {
      const now = Date.now();
      let nextState = prev;
      let finalNote: Note;

      if (isCreating) {
        const newId = Math.max(allocatedId, prev.nextId);
        nextIdRef.current = Math.max(nextIdRef.current, newId + 1);
        const targetNb =
          noteInput.notebookId !== null && noteInput.notebookId !== undefined
            ? prev.notebooks.find((nb) => nb.id === noteInput.notebookId)
            : undefined;
        finalNote = {
          id: newId,
          title: noteInput.title ?? '',
          content: noteInput.content ?? '',
          type: noteInput.type ?? 'TEXT',
          notebookId: targetNb ? targetNb.id : (noteInput.notebookId ?? null),
          notebookName: targetNb ? targetNb.name : (noteInput.notebookName ?? 'Uncategorized'),
          tagsCsv: noteInput.tagsCsv ?? '',
          colorHex: targetNb ? targetNb.colorHex : (noteInput.colorHex ?? '#FFFFFF'),
          isPinned: noteInput.isPinned ?? false,
          isFavorite: noteInput.isFavorite ?? false,
          isArchived: noteInput.isArchived ?? false,
          isPrivate: noteInput.isPrivate ?? false,
          isInTrash: noteInput.isInTrash ?? false,
          trashedTimestamp: noteInput.trashedTimestamp ?? 0,
          createdTimestamp: noteInput.createdTimestamp ?? now,
          updatedTimestamp: now,
          checklistJson: noteInput.checklistJson ?? '[]',
          attachmentsJson: noteInput.attachmentsJson ?? '[]',
          sketchPath: noteInput.sketchPath ?? null,
          smartCardMetaJson: noteInput.smartCardMetaJson ?? null,
          tableDataJson: noteInput.tableDataJson ?? null,
          codeBlocksJson: noteInput.codeBlocksJson ?? null,
          blocksJson: noteInput.blocksJson ?? null,
          fontName: noteInput.fontName ?? null,
          fontSizeSp: noteInput.fontSizeSp ?? null,
          linkedNoteIds: noteInput.linkedNoteIds ?? [],
        };
        nextState = {
          ...prev,
          notes: [finalNote, ...prev.notes],
          nextId: Math.max(prev.nextId + 1, newId + 1),
        };
      } else {
        const existing = prev.notes.find((n) => n.id === noteInput.id);
        if (!existing) return prev;
        const nextNotebookId =
          noteInput.notebookId !== undefined ? noteInput.notebookId : existing.notebookId;
        const targetNb =
          nextNotebookId !== null
            ? prev.notebooks.find((nb) => nb.id === nextNotebookId)
            : undefined;
        finalNote = {
          ...existing,
          ...noteInput,
          id: existing.id,
          notebookId: targetNb ? targetNb.id : nextNotebookId,
          notebookName: targetNb
            ? targetNb.name
            : noteInput.notebookName ?? existing.notebookName,
          colorHex: targetNb
            ? targetNb.colorHex
            : noteInput.colorHex ?? existing.colorHex,
          updatedTimestamp: now,
        };
        nextState = {
          ...prev,
          notes: prev.notes.map((n) => (n.id === existing.id ? finalNote : n)),
        };
      }

      if (finalNote.title.trim() || finalNote.content.trim() || finalNote.checklistJson !== '[]') {
        nextState = appendHistorySnapshot(
          nextState,
          finalNote,
          !noteInput.id || noteInput.id === 0 ? 'Created Note' : 'Saved Edits'
        );
      }

      // Sync any new tags in tagsCsv into tags table automatically if not present
      if (finalNote.tagsCsv.trim()) {
        const existingNames = new Set(nextState.tags.map((t) => t.name.toLowerCase()));
        let currentNextId = nextState.nextId;
        const addedTags: Tag[] = [];
        finalNote.tagsCsv.split(',').forEach((raw) => {
          const clean = raw.trim();
          if (clean && !existingNames.has(clean.toLowerCase())) {
            existingNames.add(clean.toLowerCase());
            addedTags.push({
              id: currentNextId++,
              name: clean,
              colorHex: '#FFB74D',
              noteCount: 1,
            });
          }
        });
        if (addedTags.length > 0) {
          nextState = {
            ...nextState,
            tags: [...nextState.tags, ...addedTags],
            nextId: currentNextId,
          };
        }
      }

      return nextState;
    });
    return allocatedId;
  }, []);

  const togglePinNote = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId ? { ...n, isPinned: !n.isPinned } : n
        ),
      }));
      emitToast('Note pinned status updated');
    },
    [emitToast]
  );

  const toggleFavoriteNote = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId ? { ...n, isFavorite: !n.isFavorite } : n
        ),
      }));
      emitToast('Note favorite status updated');
    },
    [emitToast]
  );

  const moveNoteToTrash = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? { ...n, isInTrash: true, trashedTimestamp: Date.now() }
            : n
        ),
      }));
      emitToast('Note moved to Trash');
    },
    [emitToast]
  );

  const moveNotesToTrash = useCallback(
    (noteIds: number[]) => {
      if (noteIds.length === 0) return;
      const idSet = new Set(noteIds);
      const now = Date.now();
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          idSet.has(n.id)
            ? { ...n, isInTrash: true, isPinned: false, trashedTimestamp: now }
            : n
        ),
      }));
      emitToast(
        noteIds.length === 1
          ? 'Note moved to Trash'
          : `Moved ${noteIds.length} notes to Trash`
      );
    },
    [emitToast]
  );

  const restoreNoteFromTrash = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId ? { ...n, isInTrash: false, trashedTimestamp: 0 } : n
        ),
      }));
      emitToast('Note restored from Trash');
    },
    [emitToast]
  );

  const deleteNotePermanently = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.filter((n) => n.id !== noteId),
        history: prev.history.filter((h) => h.noteId !== noteId),
      }));
      emitToast('Note permanently deleted');
    },
    [emitToast]
  );

  const emptyTrash = useCallback(() => {
    setDb((prev) => {
      const trashedIds = new Set(prev.notes.filter((n) => n.isInTrash).map((n) => n.id));
      return {
        ...prev,
        notes: prev.notes.filter((n) => !n.isInTrash),
        history: prev.history.filter((h) => !trashedIds.has(h.noteId)),
      };
    });
    emitToast('Trash emptied');
  }, [emitToast]);

  const duplicateNote = useCallback(
    (noteId: number) => {
      setDb((prev) => {
        const original = prev.notes.find((n) => n.id === noteId);
        if (!original) return prev;
        const now = Date.now();
        const copy: Note = {
          ...original,
          id: prev.nextId,
          title: `${original.title || 'Untitled Note'} (Copy)`,
          createdTimestamp: now,
          updatedTimestamp: now,
        };
        return {
          ...prev,
          notes: [copy, ...prev.notes],
          nextId: prev.nextId + 1,
        };
      });
      emitToast('Note duplicated');
    },
    [emitToast]
  );

  const toggleArchiveNote = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? {
                ...n,
                isArchived: !n.isArchived,
                isPinned: false,
                updatedTimestamp: Date.now(),
              }
            : n
        ),
      }));
      emitToast('Note archive status updated');
    },
    [emitToast]
  );

  const archiveNote = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? { ...n, isArchived: true, isPinned: false, updatedTimestamp: Date.now() }
            : n
        ),
      }));
      emitToast('Note archived');
    },
    [emitToast]
  );

  const unarchiveNote = useCallback(
    (noteId: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? { ...n, isArchived: false, updatedTimestamp: Date.now() }
            : n
        ),
      }));
      emitToast('Note unarchived');
    },
    [emitToast]
  );

  const setNotePrivacy = useCallback(
    (noteId: number, isPrivate: boolean) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) =>
          n.id === noteId
            ? { ...n, isPrivate, updatedTimestamp: Date.now() }
            : n
        ),
      }));
      emitToast(isPrivate ? 'Note moved to PrivateSafe' : 'Note removed from PrivateSafe');
    },
    [emitToast]
  );

  const createNotebook = useCallback(
    (name: string, colorHex?: string): number => {
      const allocatedId = nextIdRef.current++;
      setDb((prev) => {
        const createdId = Math.max(allocatedId, prev.nextId);
        nextIdRef.current = Math.max(nextIdRef.current, createdId + 1);
        const resolvedColor =
          colorHex && colorHex.trim()
            ? colorHex.trim()
            : pickNextNotebookColor(prev.notebooks.map((item) => item.colorHex));
        const nb: Notebook = {
          id: createdId,
          name: name.trim(),
          colorHex: resolvedColor,
          iconName: 'folder',
          coverStyle: 'abstract_gradient',
          orderIndex: prev.notebooks.length,
          createdTimestamp: Date.now(),
        };
        return {
          ...prev,
          notebooks: [...prev.notebooks, nb],
          nextId: Math.max(prev.nextId + 1, createdId + 1),
        };
      });
      emitToast(`Notebook '${name.trim()}' created`);
      return allocatedId;
    },
    [emitToast]
  );

  const renameNotebook = useCallback(
    (notebook: Notebook, newName: string, newColorHex: string) => {
      if (!newName.trim()) return;
      const trimmed = newName.trim();
      setDb((prev) => ({
        ...prev,
        notebooks: prev.notebooks.map((nb) =>
          nb.id === notebook.id ? { ...nb, name: trimmed, colorHex: newColorHex } : nb
        ),
        notes: prev.notes.map((n) =>
          n.notebookId === notebook.id
            ? { ...n, notebookName: trimmed, colorHex: newColorHex }
            : n
        ),
      }));
      emitToast(`Notebook updated to '${trimmed}'`);
    },
    [emitToast]
  );

  const moveNotebookUp = useCallback((notebook: Notebook) => {
    setDb((prev) => {
      const sorted = [...prev.notebooks].sort((a, b) => a.orderIndex - b.orderIndex);
      const idx = sorted.findIndex((n) => n.id === notebook.id);
      if (idx <= 0) return prev;
      const [moved] = sorted.splice(idx, 1);
      sorted.splice(idx - 1, 0, moved);
      return {
        ...prev,
        notebooks: sorted.map((nb, i) => ({ ...nb, orderIndex: i })),
      };
    });
  }, []);

  const moveNotebookDown = useCallback((notebook: Notebook) => {
    setDb((prev) => {
      const sorted = [...prev.notebooks].sort((a, b) => a.orderIndex - b.orderIndex);
      const idx = sorted.findIndex((n) => n.id === notebook.id);
      if (idx < 0 || idx >= sorted.length - 1) return prev;
      const [moved] = sorted.splice(idx, 1);
      sorted.splice(idx + 1, 0, moved);
      return {
        ...prev,
        notebooks: sorted.map((nb, i) => ({ ...nb, orderIndex: i })),
      };
    });
  }, []);

  const deleteNotebookWithAction = useCallback(
    (
      notebookId: number,
      action: DeleteNotebookAction,
      targetNotebookId: number | null = null,
      targetNotebookName = 'Uncategorized'
    ) => {
      setDb((prev) =>
        deleteNotebookWithActionInState(
          prev,
          notebookId,
          action,
          targetNotebookId,
          targetNotebookName
        )
      );
      setFilterState((prev) =>
        prev.selectedNotebookId === notebookId ? { ...prev, selectedNotebookId: null } : prev
      );
      emitToast('Notebook deleted successfully');
    },
    [emitToast]
  );

  const deleteNotebooksWithAction = useCallback(
    (
      notebookIds: number[],
      action: DeleteNotebookAction,
      targetNotebookId: number | null = null,
      targetNotebookName = 'Uncategorized'
    ) => {
      if (notebookIds.length === 0) return;
      const idSet = new Set(notebookIds);
      setDb((prev) =>
        deleteNotebooksBatchWithActionInState(
          prev,
          notebookIds,
          action,
          targetNotebookId,
          targetNotebookName
        )
      );
      setFilterState((prev) =>
        prev.selectedNotebookId !== null && idSet.has(prev.selectedNotebookId)
          ? { ...prev, selectedNotebookId: null }
          : prev
      );
      emitToast(
        notebookIds.length === 1
          ? 'Notebook deleted successfully'
          : `Deleted ${notebookIds.length} notebooks`
      );
    },
    [emitToast]
  );

  const deleteNotebook = useCallback(
    (notebook: Notebook) => {
      deleteNotebookWithAction(notebook.id, 'MOVE_TO_UNCATEGORIZED');
    },
    [deleteNotebookWithAction]
  );

  const createTag = useCallback(
    (name: string, colorHex: string) => {
      const trimmed = name.trim();
      if (!trimmed) return;
      setDb((prev) => {
        const exists = prev.tags.some(
          (t) => t.name.toLowerCase() === trimmed.toLowerCase()
        );
        if (exists) return prev;
        const newTag: Tag = {
          id: prev.nextId,
          name: trimmed,
          colorHex,
          noteCount: 0,
        };
        return {
          ...prev,
          tags: [...prev.tags, newTag],
          nextId: prev.nextId + 1,
        };
      });
      emitToast(`Tag '${trimmed}' created`);
    },
    [emitToast]
  );

  const deleteTags = useCallback(
    (tagIds: number[]) => {
      if (tagIds.length === 0) return;
      const idSet = new Set(tagIds);
      const deletedNames = new Set(
        dbRef.current.tags
          .filter((t) => idSet.has(t.id))
          .map((t) => t.name.toLowerCase())
      );
      setDb((prev) => ({
        ...prev,
        tags: prev.tags.filter((t) => !idSet.has(t.id)),
      }));
      setFilterState((prev) =>
        prev.selectedTag && deletedNames.has(prev.selectedTag.toLowerCase())
          ? { ...prev, selectedTag: null }
          : prev
      );
      emitToast(
        tagIds.length === 1 ? 'Tag deleted' : `Deleted ${tagIds.length} tags`
      );
    },
    [emitToast]
  );

  const deleteTag = useCallback(
    (tagId: number) => {
      deleteTags([tagId]);
    },
    [deleteTags]
  );

  const updateSettings = useCallback(
    (newSettings: AppSettings) => {
      setSettings(newSettings);
      saveSettings(newSettings);
      emitToast('Settings updated');
    },
    [emitToast]
  );

  const setPrivateSafePasscode = useCallback(
    (passcode: string) => {
      setSettings((prev) => {
        const updated = { ...prev, privateSafePasscode: passcode };
        saveSettings(updated);
        return updated;
      });
      setIsPrivateSafeUnlocked(true);
      emitToast('PrivateSafe passcode set');
    },
    [emitToast]
  );

  const unlockPrivateSafe = useCallback(
    (passcode: string): boolean => {
      if (!settings.privateSafePasscode || passcode === settings.privateSafePasscode) {
        setIsPrivateSafeUnlocked(true);
        emitToast('PrivateSafe unlocked');
        return true;
      }
      emitToast('Incorrect PrivateSafe passcode');
      return false;
    },
    [emitToast, settings.privateSafePasscode]
  );

  const lockPrivateSafe = useCallback(() => {
    setIsPrivateSafeUnlocked(false);
    emitToast('PrivateSafe locked');
  }, [emitToast]);

  const getHistoryForNote = useCallback(
    (noteId: number) =>
      db.history
        .filter((h) => h.noteId === noteId)
        .sort((a, b) => b.timestamp - a.timestamp),
    [db.history]
  );

  const saveManualHistorySnapshot = useCallback(
    (noteInput: Partial<Note> & { id: number }, summary = 'Manual Snapshot') => {
      setDb((prev) => {
        const existing = prev.notes.find((n) => n.id === noteInput.id);
        const targetNote: Note = existing
          ? { ...existing, ...noteInput }
          : {
              id: noteInput.id,
              title: noteInput.title ?? '',
              content: noteInput.content ?? '',
              type: noteInput.type ?? 'TEXT',
              notebookId: null,
              notebookName: 'Uncategorized',
              tagsCsv: noteInput.tagsCsv ?? '',
              colorHex: noteInput.colorHex ?? '#FFFFFF',
              isPinned: false,
              isFavorite: false,
              isArchived: false,
              isPrivate: false,
              isInTrash: false,
              trashedTimestamp: 0,
              createdTimestamp: Date.now(),
              updatedTimestamp: Date.now(),
              checklistJson: noteInput.checklistJson ?? '[]',
              attachmentsJson: noteInput.attachmentsJson ?? '[]',
              sketchPath: null,
              smartCardMetaJson: null,
              tableDataJson: null,
              fontName: null,
              fontSizeSp: null,
            };
        const snapshotId = prev.nextId;
        const snapshot: NoteHistory = {
          id: snapshotId,
          noteId: targetNote.id,
          timestamp: Date.now(),
          title: targetNote.title,
          content: targetNote.content,
          checklistJson: targetNote.checklistJson,
          attachmentsJson: targetNote.attachmentsJson,
          tagsCsv: targetNote.tagsCsv,
          colorHex: targetNote.colorHex,
          fontName: targetNote.fontName,
          fontSizeSp: targetNote.fontSizeSp,
          changeSummary: summary,
        };
        return {
          ...prev,
          history: [snapshot, ...prev.history],
          nextId: snapshotId + 1,
        };
      });
      emitToast('Version snapshot saved');
    },
    [emitToast]
  );

  const revertNoteToHistory = useCallback(
    (noteId: number, historyId: number): Note | null => {
      let restoredResult: Note | null = null;
      setDb((prev) => {
        const currentNote = prev.notes.find((n) => n.id === noteId);
        const historyItem = prev.history.find((h) => h.id === historyId);
        if (!currentNote || !historyItem) return prev;

        const withBackup = appendHistorySnapshot(prev, currentNote, 'Pre-restore Backup');
        const restoredNote: Note = {
          ...currentNote,
          title: historyItem.title,
          content: historyItem.content,
          checklistJson: historyItem.checklistJson,
          attachmentsJson: historyItem.attachmentsJson,
          tagsCsv: historyItem.tagsCsv,
          colorHex: historyItem.colorHex,
          fontName: historyItem.fontName,
          fontSizeSp: historyItem.fontSizeSp,
          updatedTimestamp: Date.now(),
        };
        restoredResult = restoredNote;
        return {
          ...withBackup,
          notes: withBackup.notes.map((n) => (n.id === noteId ? restoredNote : n)),
        };
      });
      if (restoredResult) {
        emitToast('Restored version from history');
      }
      return restoredResult;
    },
    [emitToast]
  );

  const ingestParsedBundle = useCallback(
    (bundle: ParsedImportBundle, fallbackNotebookName: string): number => {
      const parsedNotes = bundle.notes;
      if (parsedNotes.length === 0 && bundle.notebooks.length === 0) return 0;

      setDb((prev) => {
        let currentNextId = prev.nextId;
        const now = Date.now();

        const updatedNotebooks = [...prev.notebooks];
        const notebookByLowerName = new Map<string, Notebook>();
        updatedNotebooks.forEach((nb) => {
          notebookByLowerName.set(nb.name.trim().toLowerCase(), nb);
        });

        const ensureNotebook = (
          rawName: string,
          template?: Partial<Notebook>
        ): Notebook | null => {
          const cleanName = rawName.trim();
          if (!cleanName || cleanName.toLowerCase() === 'uncategorized') {
            return null;
          }
          const key = cleanName.toLowerCase();
          const existing = notebookByLowerName.get(key);
          if (existing) return existing;

          const created: Notebook = {
            id: currentNextId++,
            name: cleanName,
            colorHex:
              template?.colorHex ||
              pickNextNotebookColor(updatedNotebooks.map((item) => item.colorHex)),
            iconName: template?.iconName || 'folder',
            coverStyle: template?.coverStyle || 'abstract_gradient',
            orderIndex:
              typeof template?.orderIndex === 'number'
                ? template.orderIndex
                : updatedNotebooks.length,
            createdTimestamp: template?.createdTimestamp || now,
          };
          updatedNotebooks.push(created);
          notebookByLowerName.set(key, created);
          return created;
        };

        const templateByLowerName = new Map<string, Partial<Notebook>>();
        bundle.notebooks.forEach((nb) => {
          const cleanName = (nb.name || '').trim();
          if (!cleanName) return;
          templateByLowerName.set(cleanName.toLowerCase(), nb);
          ensureNotebook(cleanName, nb);
        });

        const oldIdToNewId = new Map<number, number>();
        const preAllocatedIds = parsedNotes.map((p) => {
          const newId = currentNextId++;
          if (typeof p.id === 'number') {
            oldIdToNewId.set(p.id, newId);
          }
          return newId;
        });

        const insertedNotes: Note[] = parsedNotes.map((p, idx) => {
          const desiredName = (p.notebookName || fallbackNotebookName || 'Uncategorized').trim();
          const nb = ensureNotebook(
            desiredName,
            templateByLowerName.get(desiredName.toLowerCase())
          );

          const remappedLinks = Array.isArray(p.linkedNoteIds)
            ? p.linkedNoteIds
                .map((oldId) => oldIdToNewId.get(oldId))
                .filter((id): id is number => typeof id === 'number')
            : [];

          return {
            id: preAllocatedIds[idx],
            title: p.title ?? 'Imported Note',
            content: p.content ?? '',
            type: p.type ?? 'TEXT',
            notebookId: nb ? nb.id : null,
            notebookName: nb ? nb.name : 'Uncategorized',
            tagsCsv: p.tagsCsv ?? 'Imported',
            colorHex: nb ? nb.colorHex : p.colorHex ?? '#FFFFFF',
            isPinned: Boolean(p.isPinned),
            isFavorite: Boolean(p.isFavorite),
            isArchived: Boolean(p.isArchived),
            isPrivate: Boolean(p.isPrivate),
            isInTrash: Boolean(p.isInTrash),
            trashedTimestamp: p.isInTrash ? p.trashedTimestamp || now : 0,
            createdTimestamp: p.createdTimestamp || now,
            updatedTimestamp: p.updatedTimestamp || now,
            checklistJson: p.checklistJson ?? '[]',
            attachmentsJson: p.attachmentsJson ?? '[]',
            sketchPath: p.sketchPath ?? null,
            smartCardMetaJson: p.smartCardMetaJson ?? null,
            tableDataJson: p.tableDataJson ?? null,
            fontName: p.fontName ?? null,
            fontSizeSp: p.fontSizeSp ?? null,
            linkedNoteIds: remappedLinks,
          };
        });

        const existingTagNames = new Set(prev.tags.map((t) => t.name.toLowerCase()));
        const addedTags: Tag[] = [];
        const addTagName = (rawName: string, colorHex = '#FFB74D') => {
          const clean = rawName.trim();
          if (!clean) return;
          const lower = clean.toLowerCase();
          if (existingTagNames.has(lower)) return;
          existingTagNames.add(lower);
          addedTags.push({
            id: currentNextId++,
            name: clean,
            colorHex,
            noteCount: 1,
          });
        };

        bundle.tags.forEach((t) => {
          if (t.name) addTagName(t.name, t.colorHex || '#FFB74D');
        });
        insertedNotes.forEach((n) => {
          if (n.tagsCsv) {
            n.tagsCsv.split(',').forEach((t) => addTagName(t));
          }
        });

        let nextState: DatabaseState = {
          ...prev,
          notebooks: updatedNotebooks,
          notes: [...insertedNotes, ...prev.notes],
          tags: [...prev.tags, ...addedTags],
          nextId: currentNextId,
        };

        for (const n of insertedNotes) {
          nextState = appendHistorySnapshot(nextState, n, 'Imported from file');
        }
        return nextState;
      });
      return parsedNotes.length;
    },
    []
  );

  const importFiles = useCallback(
    async (files: FileList | File[], targetNotebookName = 'Imported Notes'): Promise<number> => {
      const fileArray = Array.from(files);
      const mergedBundle: ParsedImportBundle = {
        notes: [],
        notebooks: [],
        tags: [],
      };
      for (const file of fileArray) {
        const text = await file.text();
        const bundle = parseContentToImportBundle(text, file.name, targetNotebookName);
        mergedBundle.notes.push(...bundle.notes);
        mergedBundle.notebooks.push(...bundle.notebooks);
        mergedBundle.tags.push(...bundle.tags);
        if (bundle.privateSafePasscode && !mergedBundle.privateSafePasscode) {
          mergedBundle.privateSafePasscode = bundle.privateSafePasscode;
        }
      }
      if (mergedBundle.privateSafePasscode && !settingsRef.current.privateSafePasscode) {
        const updatedSettings = {
          ...settingsRef.current,
          privateSafePasscode: mergedBundle.privateSafePasscode,
        };
        setSettings(updatedSettings);
        saveSettings(updatedSettings);
      }
      const count = ingestParsedBundle(mergedBundle, targetNotebookName);
      emitToast(`Imported ${count} note(s) across ${fileArray.length} file(s) offline`);
      return count;
    },
    [emitToast, ingestParsedBundle]
  );

  const importLocalNotes = useCallback(
    (sourceType: string, targetNotebookName: string, count: number): number => {
      const md = buildMigrationSampleMarkdown(sourceType, count);
      const bundle = parseContentToImportBundle(
        md,
        `Imported_${sourceType}.md`,
        targetNotebookName
      );
      const savedCount = ingestParsedBundle(bundle, targetNotebookName);
      emitToast(`Import completed: ${savedCount} note(s) added`);
      return savedCount;
    },
    [emitToast, ingestParsedBundle]
  );

  const restoreFullBackupJson = useCallback(
    (jsonString: string): number => {
      const bundle = parseContentToImportBundle(jsonString, 'backup.json', 'Uncategorized');
      if (bundle.privateSafePasscode && !settingsRef.current.privateSafePasscode) {
        const updatedSettings = {
          ...settingsRef.current,
          privateSafePasscode: bundle.privateSafePasscode,
        };
        setSettings(updatedSettings);
        saveSettings(updatedSettings);
      }
      const count = ingestParsedBundle(bundle, 'Uncategorized');
      const privateCount = bundle.notes.filter((n) => n.isPrivate && !n.isInTrash).length;
      const trashedCount = bundle.notes.filter((n) => n.isInTrash).length;
      const extras: string[] = [];
      if (privateCount > 0) extras.push(`${privateCount} in PrivateSafe`);
      if (trashedCount > 0) extras.push(`${trashedCount} in Trash`);
      const suffix = extras.length > 0 ? ` (${extras.join(', ')})` : '';
      emitToast(`Restored ${count} note(s) with folders preserved${suffix}`);
      return count;
    },
    [emitToast, ingestParsedBundle]
  );

  const seedSampleMindMapWorkspace = useCallback(() => {
    const sampleGroups = buildSampleMindMapData();
    setDb((prev) => {
      let nextId = prev.nextId;
      const now = Date.now();
      const createdNotebooks: Notebook[] = [];
      const createdNotes: Note[] = [];
      const existingTagNames = new Set(prev.tags.map((t) => t.name.toLowerCase()));
      const createdTags: Tag[] = [];

      sampleGroups.forEach((group, gIdx) => {
        const existingNb = prev.notebooks.find(
          (nb) => nb.name.toLowerCase() === group.notebookName.toLowerCase()
        );
        const nbId = existingNb ? existingNb.id : nextId++;
        if (!existingNb) {
          createdNotebooks.push({
            id: nbId,
            name: group.notebookName,
            colorHex: group.notebookColor,
            iconName: 'folder',
            coverStyle: 'abstract_gradient',
            orderIndex: prev.notebooks.length + gIdx,
            createdTimestamp: now,
          });
        }

        group.notes.forEach((item) => {
          const noteId = nextId++;
          createdNotes.push({
            id: noteId,
            title: item.title,
            content: item.content,
            type: item.type,
            notebookId: nbId,
            notebookName: group.notebookName,
            tagsCsv: item.tagsCsv,
            colorHex: existingNb ? existingNb.colorHex : group.notebookColor,
            isPinned: false,
            isFavorite: false,
            isArchived: false,
            isPrivate: false,
            isInTrash: false,
            trashedTimestamp: 0,
            createdTimestamp: now,
            updatedTimestamp: now,
            checklistJson: item.checklist ? JSON.stringify(item.checklist) : '[]',
            attachmentsJson: '[]',
            sketchPath: null,
            smartCardMetaJson: null,
            tableDataJson: null,
            fontName: null,
            fontSizeSp: null,
          });

          item.tagsCsv.split(',').forEach((rawTag) => {
            const clean = rawTag.trim();
            if (clean && !existingTagNames.has(clean.toLowerCase())) {
              existingTagNames.add(clean.toLowerCase());
              createdTags.push({
                id: nextId++,
                name: clean,
                colorHex: group.notebookColor,
                noteCount: 1,
              });
            }
          });
        });
      });

      return {
        ...prev,
        notebooks: [...prev.notebooks, ...createdNotebooks],
        notes: [...createdNotes, ...prev.notes],
        tags: [...prev.tags, ...createdTags],
        nextId,
      };
    });
    emitToast('Sample mind map workspace created');
  }, [emitToast]);

  const linkNotes = useCallback(
    (noteIdA: number, noteIdB: number) => {
      if (!noteIdA || !noteIdB || noteIdA === noteIdB) return;
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => {
          if (n.id === noteIdA) {
            const existing = n.linkedNoteIds || [];
            if (existing.includes(noteIdB)) return n;
            return {
              ...n,
              linkedNoteIds: [...existing, noteIdB],
              updatedTimestamp: Date.now(),
            };
          }
          if (n.id === noteIdB) {
            const existing = n.linkedNoteIds || [];
            if (existing.includes(noteIdA)) return n;
            return {
              ...n,
              linkedNoteIds: [...existing, noteIdA],
              updatedTimestamp: Date.now(),
            };
          }
          return n;
        }),
      }));
      emitToast('Notes connected on Mind Map');
    },
    [emitToast]
  );

  const unlinkNotes = useCallback(
    (noteIdA: number, noteIdB: number) => {
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => {
          if (n.id === noteIdA) {
            return {
              ...n,
              linkedNoteIds: (n.linkedNoteIds || []).filter((id) => id !== noteIdB),
              updatedTimestamp: Date.now(),
            };
          }
          if (n.id === noteIdB) {
            return {
              ...n,
              linkedNoteIds: (n.linkedNoteIds || []).filter((id) => id !== noteIdA),
              updatedTimestamp: Date.now(),
            };
          }
          return n;
        }),
      }));
      emitToast('Connection removed');
    },
    [emitToast]
  );

  const moveNoteToNotebook = useCallback(
    (noteId: number, notebookId: number | null) => {
      setDb((prev) => {
        const nb =
          notebookId !== null
            ? prev.notebooks.find((item) => item.id === notebookId)
            : null;
        const nextNotebookName = nb ? nb.name : 'Uncategorized';
        const nextNotebookId = nb ? nb.id : null;
        return {
          ...prev,
          notes: prev.notes.map((n) =>
            n.id === noteId
              ? {
                  ...n,
                  notebookId: nextNotebookId,
                  notebookName: nextNotebookName,
                  colorHex: nb ? nb.colorHex : '#FFFFFF',
                  updatedTimestamp: Date.now(),
                }
              : n
          ),
        };
      });
      emitToast('Note moved to branch');
    },
    [emitToast]
  );

  const addSubItemToNote = useCallback(
    (noteId: number, text: string) => {
      const clean = text.trim();
      if (!clean) return;
      setDb((prev) => ({
        ...prev,
        notes: prev.notes.map((n) => {
          if (n.id !== noteId) return n;
          if (n.type === 'CHECKLIST') {
            let list: { id: string; text: string; isChecked: boolean; indentLevel: number }[] = [];
            try {
              const parsed = JSON.parse(n.checklistJson || '[]');
              if (Array.isArray(parsed)) list = parsed;
            } catch {
              list = [];
            }
            list.push({
              id: crypto.randomUUID(),
              text: clean,
              isChecked: false,
              indentLevel: 0,
            });
            return {
              ...n,
              checklistJson: JSON.stringify(list),
              updatedTimestamp: Date.now(),
            };
          }
          const nextContent = n.content.trim()
            ? `${n.content.trimEnd()}\n- ${clean}`
            : `- ${clean}`;
          return {
            ...n,
            content: nextContent,
            updatedTimestamp: Date.now(),
          };
        }),
      }));
      emitToast('Sub-item added to note');
    },
    [emitToast]
  );

  const emitToastRef = useRef(emitToast);
  emitToastRef.current = emitToast;

  const refreshLanStatus = useCallback(async () => {
    try {
      const status = await fetchLanMode(lanToken);
      setLanStatus(status);
      setIsLanClient(status.isLanClient);
      if (status.isLanClient && !lanToken) {
        setLanClientUnlocked(false);
        setDb({ notes: [], notebooks: [], tags: [], history: [], nextId: 1 });
      }
      if (!status.isLanClient && status.hostAuthenticated) {
        lastLanVersionRef.current = Math.max(
          lastLanVersionRef.current,
          status.workspaceVersion || 0
        );
      }
    } catch {
      setIsLanClient(false);
      setLanStatus(null);
    } finally {
      setLanModeReady(true);
    }
  }, [lanToken]);

  // Initial LAN mode detection on startup
  useEffect(() => {
    void refreshLanStatus();
  }, [refreshLanStatus]);

  const encryptWorkspaceForLan = useCallback(
    async (state: DatabaseState): Promise<SharedLanWorkspace> => {
      const json = JSON.stringify(state);
      if (lanE2eeKeyRef.current) {
        return encryptE2eeWorkspaceWithKey(
          json,
          lanE2eeKeyRef.current.key,
          lanE2eeKeyRef.current.saltBase64
        );
      }
      if (lanE2eePassphraseRef.current) {
        const { envelope, key, saltBase64 } = await encryptE2eeWorkspace(
          json,
          lanE2eePassphraseRef.current
        );
        lanE2eeKeyRef.current = { key, saltBase64 };
        return envelope;
      }
      return state;
    },
    []
  );

  const decryptWorkspaceFromLan = useCallback(
    async (payload: SharedLanWorkspace): Promise<DatabaseState | null> => {
      if (isE2eeWorkspaceEnvelope(payload)) {
        let plaintext: string;
        if (lanE2eeKeyRef.current && payload.salt === lanE2eeKeyRef.current.saltBase64) {
          plaintext = decryptTextWithKey(payload, lanE2eeKeyRef.current.key);
        } else if (lanE2eePassphraseRef.current) {
          const decrypted = await decryptWithPassphrase(
            payload,
            lanE2eePassphraseRef.current
          );
          lanE2eeKeyRef.current = {
            key: decrypted.key,
            saltBase64: decrypted.saltBase64,
          };
          plaintext = decrypted.plaintext;
        } else {
          throw new Error('LAN passphrase required to decrypt workspace');
        }
        const parsed = JSON.parse(plaintext) as DatabaseState;
        if (parsed && Array.isArray(parsed.notes)) {
          return hydrateDatabaseState(parsed);
        }
        return null;
      }
      if (payload && typeof payload === 'object' && Array.isArray(payload.notes)) {
        return hydrateDatabaseState(payload);
      }
      return null;
    },
    []
  );

  // Android Capacitor native listener for incoming remote LAN workspace updates
  useEffect(() => {
    const cap = getCapacitorLanPlugin();
    if (!cap?.addListener) return;
    let cancelled = false;
    let removeFn: (() => Promise<void> | void) | null = null;
    try {
      const handleOrPromise = cap.addListener('workspaceUpdated', (data) => {
        try {
          const parsed = JSON.parse(data.workspaceJson) as SharedLanWorkspace;
          void decryptWorkspaceFromLan(parsed)
            .then((decrypted) => {
              if (!cancelled && decrypted) {
                skipNextLanPushRef.current = true;
                lastLanVersionRef.current = data.version;
                setDb(decrypted);
                setLanLastSyncedAt(Date.now());
              }
            })
            .catch(() => undefined);
        } catch {
          // Ignore malformed payload
        }
      });
      void Promise.resolve(handleOrPromise)
        .then((handle) => {
          if (cancelled) {
            void handle?.remove?.();
          } else if (handle?.remove) {
            removeFn = handle.remove;
          }
        })
        .catch(() => undefined);
    } catch {
      // Ignore listener registration errors on unsupported WebViews
    }
    return () => {
      cancelled = true;
      if (removeFn) {
        try {
          void removeFn();
        } catch {
          // Ignore cleanup errors
        }
      }
    };
  }, [decryptWorkspaceFromLan]);

  // Periodic polling for bidirectional sync while LAN sharing is active
  useEffect(() => {
    const activeSync =
      (isLanClient && lanClientUnlocked && Boolean(lanToken)) ||
      (!isLanClient && Boolean(lanStatus?.serverRunning) && Boolean(lanToken));

    if (!activeSync || !lanToken) return;

    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const status = await fetchLanMode(lanToken);
        if (cancelled) return;
        setLanStatus(status);
        if (status.workspaceVersion > lastLanVersionRef.current) {
          if (isLanClient || !getCapacitorLanPlugin()) {
            const pulled = await pullLanWorkspace(lanToken);
            if (cancelled) return;
            if (pulled.version > lastLanVersionRef.current && pulled.workspace) {
              const decrypted = await decryptWorkspaceFromLan(pulled.workspace);
              if (cancelled || !decrypted) return;
              if (pulled.version > lastLanVersionRef.current) {
                skipNextLanPushRef.current = true;
                lastLanVersionRef.current = pulled.version;
                setDb(decrypted);
                setLanLastSyncedAt(Date.now());
              }
            }
          }
        }
      } catch (err) {
        if (cancelled) return;
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('401') || msg.toLowerCase().includes('authentication')) {
          setLanToken(null);
          lanE2eePassphraseRef.current = null;
          lanE2eeKeyRef.current = null;
          if (isLanClient) {
            setLanClientUnlocked(false);
            setDb(createEmptyDatabaseState());
            emitToastRef.current('Local network session disconnected');
          }
        }
      }
    }, 3000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    isLanClient,
    lanClientUnlocked,
    lanStatus?.serverRunning,
    lanToken,
    decryptWorkspaceFromLan,
  ]);

  // Debounced push of local workspace edits to LAN server (E2EE before leaving browser)
  useEffect(() => {
    const canPush =
      (isLanClient && lanClientUnlocked && Boolean(lanToken)) ||
      (!isLanClient &&
        vaultMode === 'unlocked' &&
        Boolean(lanStatus?.serverRunning) &&
        Boolean(lanToken));

    if (!canPush || !lanToken) return;
    if (skipNextLanPushRef.current) {
      skipNextLanPushRef.current = false;
      return;
    }

    const timer = window.setTimeout(async () => {
      try {
        const payload = await encryptWorkspaceForLan(dbRef.current);
        const res = await pushLanWorkspace(payload, lanToken);
        lastLanVersionRef.current = Math.max(lastLanVersionRef.current, res.version);
        setLanLastSyncedAt(Date.now());
      } catch {
        // Ignore transient sync error
      }
    }, 350);

    return () => window.clearTimeout(timer);
  }, [
    db,
    isLanClient,
    lanClientUnlocked,
    lanStatus?.serverRunning,
    lanToken,
    vaultMode,
    encryptWorkspaceForLan,
  ]);

  const unlockLanClient = useCallback(
    async (password: string) => {
      const res = await loginLan(password);
      lanE2eePassphraseRef.current = password;
      lanE2eeKeyRef.current = null;
      if (res.workspace) {
        const decrypted = await decryptWorkspaceFromLan(res.workspace);
        if (decrypted) {
          skipNextLanPushRef.current = true;
          setDb(decrypted);
        }
      }
      setLanToken(res.token);
      lastLanVersionRef.current = res.version || 1;
      setLanClientUnlocked(true);
      setLanLastSyncedAt(Date.now());
      const status = await fetchLanMode(res.token).catch(() => null);
      if (status) setLanStatus(status);
    },
    [decryptWorkspaceFromLan]
  );

  const lockLanClient = useCallback(async () => {
    if (lanToken) {
      await logoutLan(lanToken);
    }
    setLanToken(null);
    lanE2eePassphraseRef.current = null;
    lanE2eeKeyRef.current = null;
    setLanClientUnlocked(false);
    setDb(createEmptyDatabaseState());
  }, [lanToken]);

  const unlockHostLanControls = useCallback(
    async (password: string) => {
      const res = await loginLan(password);
      lanE2eePassphraseRef.current = password;
      lanE2eeKeyRef.current = null;
      setLanToken(res.token);
      lastLanVersionRef.current = res.version || 1;
      const status = await fetchLanMode(res.token);
      setLanStatus(status);
      emitToast('Local network controls unlocked');
    },
    [emitToast]
  );

  const startHostLanServer = useCallback(
    async (password: string, port: number) => {
      const effectivePassphrase = password.trim() || lanE2eePassphraseRef.current || '';
      if (!effectivePassphrase) {
        throw new Error('LAN password is required for end-to-end encryption.');
      }
      lanE2eePassphraseRef.current = effectivePassphrase;
      lanE2eeKeyRef.current = null;
      const encryptedWorkspace = await encryptWorkspaceForLan(dbRef.current);
      const { status, token } = await startLanServer({
        password: effectivePassphrase,
        port,
        workspace: encryptedWorkspace,
        token: lanToken,
      });
      if (token) setLanToken(token);
      setLanStatus(status);
      lastLanVersionRef.current = status.workspaceVersion || 1;
      setLanLastSyncedAt(Date.now());
      emitToast(`HTTPS E2EE server started on port ${status.port}`);
    },
    [lanToken, emitToast, encryptWorkspaceForLan]
  );

  const stopHostLanServer = useCallback(async () => {
    const tokenToUse = lanToken || (getCapacitorLanPlugin() ? 'native-host' : '');
    if (!tokenToUse) {
      throw new Error('Unlock local network controls first');
    }
    const status = await stopLanServer(tokenToUse);
    setLanStatus(status);
    if (!status.envLocked) {
      setLanToken(null);
      lanE2eePassphraseRef.current = null;
      lanE2eeKeyRef.current = null;
    }
    emitToast('Local network server stopped');
  }, [lanToken, emitToast]);

  const changeHostLanPassword = useCallback(
    async (newPassword: string) => {
      const tokenToUse = lanToken || (getCapacitorLanPlugin() ? 'native-host' : '');
      if (!tokenToUse) {
        throw new Error('Unlock local network controls first');
      }
      await updateLanPassword(newPassword, tokenToUse);
      lanE2eePassphraseRef.current = newPassword;
      lanE2eeKeyRef.current = null;
      const encryptedWorkspace = await encryptWorkspaceForLan(dbRef.current);
      const pushRes = await pushLanWorkspace(encryptedWorkspace, tokenToUse);
      lastLanVersionRef.current = Math.max(lastLanVersionRef.current, pushRes.version);
      const status = await fetchLanMode(tokenToUse);
      setLanStatus(status);
      emitToast('LAN password & E2EE key updated; old devices disconnected');
    },
    [lanToken, emitToast, encryptWorkspaceForLan]
  );

  const revokeAllLanClients = useCallback(async () => {
    const tokenToUse = lanToken || (getCapacitorLanPlugin() ? 'native-host' : '');
    if (!tokenToUse) {
      throw new Error('Unlock local network controls first');
    }
    await revokeAllLanSessions(tokenToUse);
    const status = await fetchLanMode(tokenToUse);
    setLanStatus(status);
    emitToast('All remote devices disconnected');
  }, [lanToken, emitToast]);

  const syncLanNow = useCallback(async () => {
    const tokenToUse = lanToken || (getCapacitorLanPlugin() ? 'native-host' : '');
    if (!tokenToUse) return;
    const encryptedWorkspace = await encryptWorkspaceForLan(dbRef.current);
    const res = await pushLanWorkspace(encryptedWorkspace, tokenToUse);
    lastLanVersionRef.current = Math.max(lastLanVersionRef.current, res.version);
    setLanLastSyncedAt(Date.now());
    const status = await fetchLanMode(tokenToUse).catch(() => null);
    if (status) setLanStatus(status);
    emitToast('Encrypted notes synced on local network');
  }, [lanToken, emitToast, encryptWorkspaceForLan]);

  const unlockVault = useCallback(
    async (password: string) => {
      const { state, key, saltBase64 } = await loadEncryptedVault(password);
      const hydrated = hydrateDatabaseState(state);
      vaultKeyRef.current = { key, saltBase64 };
      nextIdRef.current = Math.max(1, hydrated.nextId);
      setDb(hydrated);
      setVaultEncrypted(true);
      setVaultMode('unlocked');
    },
    []
  );

  const setupVaultEncryption = useCallback(
    async (password: string) => {
      const { key, saltBase64 } = await createEncryptedVault(dbRef.current, password);
      vaultKeyRef.current = { key, saltBase64 };
      setVaultEncrypted(true);
      setVaultMode('unlocked');
      emitToast('Local AES-256-GCM encryption enabled');
    },
    [emitToast]
  );

  const changeVaultPassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (vaultEncryptedRef.current) {
        await loadEncryptedVault(currentPassword);
      }
      const { key, saltBase64 } = await createEncryptedVault(dbRef.current, newPassword);
      vaultKeyRef.current = { key, saltBase64 };
      setVaultEncrypted(true);
      setVaultMode('unlocked');
      emitToast(
        vaultEncryptedRef.current
          ? 'Master password updated'
          : 'Local AES-256-GCM encryption enabled'
      );
    },
    [emitToast]
  );

  const skipVaultSetup = useCallback(() => {
    setPlainOptOut(true);
    setVaultEncrypted(false);
    setVaultMode('unlocked');
  }, []);

  const lockVaultNow = useCallback(() => {
    if (!vaultEncryptedRef.current) return;
    flushLocalPersistence();
    vaultKeyRef.current = null;
    setIsPrivateSafeUnlocked(false);
    setDb(createEmptyDatabaseState());
    setVaultMode('locked');
  }, [flushLocalPersistence]);

  const value: NotesContextValue = {
    settings,
    isDarkTheme,
    currentSection,
    filterState,
    isPrivateSafeUnlocked,
    allNotebooks,
    allTags,
    rawNotes,
    filteredNotes,
    pinnedNotes,
    recentNotes,
    privateNotes,
    trashNotes,
    archivedNotes,
    toastMessage,
    dismissToast,
    emitToast,
    selectSection,
    goBackSection,
    registerBackHandler,
    invokeRegisteredBackHandler,
    updateSearchQuery: (query) =>
      setFilterState((prev) => ({ ...prev, searchQuery: query })),
    setNotebookFilter: (notebookId) =>
      setFilterState((prev) => ({ ...prev, selectedNotebookId: notebookId })),
    setTagFilter: (tag) =>
      setFilterState((prev) => ({ ...prev, selectedTag: tag })),
    setTypeFilter: (type) =>
      setFilterState((prev) => ({ ...prev, selectedType: type })),
    setSortOrder: (sortOrder) =>
      setFilterState((prev) => ({ ...prev, sortOrder })),
    toggleViewMode: () =>
      setFilterState((prev) => ({
        ...prev,
        viewMode: prev.viewMode === 'GRID' ? 'LIST' : 'GRID',
      })),
    getNoteById,
    saveNote,
    togglePinNote,
    toggleFavoriteNote,
    moveNoteToTrash,
    moveNotesToTrash,
    restoreNoteFromTrash,
    deleteNotePermanently,
    emptyTrash,
    duplicateNote,
    toggleArchiveNote,
    archiveNote,
    unarchiveNote,
    setNotePrivacy,
    createNotebook,
    renameNotebook,
    moveNotebookUp,
    moveNotebookDown,
    deleteNotebookWithAction,
    deleteNotebooksWithAction,
    deleteNotebook,
    createTag,
    deleteTag,
    deleteTags,
    updateSettings,
    setPrivateSafePasscode,
    unlockPrivateSafe,
    lockPrivateSafe,
    getHistoryForNote,
    revertNoteToHistory,
    saveManualHistorySnapshot,
    importFiles,
    importLocalNotes,
    restoreFullBackupJson,
    seedSampleMindMapWorkspace,
    linkNotes,
    unlinkNotes,
    moveNoteToNotebook,
    addSubItemToNote,
    lanModeReady,
    isLanClient,
    lanClientUnlocked,
    lanStatus,
    lanAuthenticated: Boolean(lanToken) || Boolean(getCapacitorLanPlugin()),
    lanLastSyncedAt,
    refreshLanStatus,
    unlockLanClient,
    lockLanClient,
    unlockHostLanControls,
    startHostLanServer,
    stopHostLanServer,
    changeHostLanPassword,
    revokeAllLanClients,
    syncLanNow,
    vaultMode,
    vaultEncrypted,
    existingPlaintextCount: !vaultEncrypted ? db.notes.length : 0,
    unlockVault,
    setupVaultEncryption,
    changeVaultPassword,
    skipVaultSetup,
    lockVaultNow,
  };

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}

export function useNotes(): NotesContextValue {
  const ctx = useContext(NotesContext);
  if (!ctx) throw new Error('useNotes must be used within NotesProvider');
  return ctx;
}
