import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Code2,
  Download,
  ExternalLink,
  Folder,
  History,
  Indent,
  Info,
  Lock,
  LockOpen,
  Outdent,
  Paintbrush,
  Palette,
  Paperclip,
  Pin,
  Plus,
  Redo2,
  Star,
  Tag as TagIcon,
  Terminal,
  Trash2,
  Undo2,
  X,
} from 'lucide-react';
import { useNotes } from '../context/NotesContext';
import {
  ChecklistItem,
  EditorMode,
  Note,
  NoteAttachment,
  NoteType,
  SmartCardMeta,
  TableData,
} from '../types/models';
import {
  getCssFontFamily,
  NOTE_COLORS_LIGHT,
  NOTE_TYPE_LABELS,
  resolveAccentForText,
  resolveNoteCardSurface,
} from '../constants/theme';
import { DrawingCanvas } from '../components/DrawingCanvas';
import { RichFormattingToolbar } from '../components/RichFormattingToolbar';
import { PrivateSafeAuthDialog } from '../components/PrivateSafeAuthDialog';

interface NoteEditorScreenProps {
  noteId: number;
  initialType?: NoteType;
  initialNotebookId?: number | null;
  onBack: () => void;
  onOpenHistory: (savedNoteId: number) => void;
  onOpenInfo: (note: Note) => void;
  onExportNote: (note: Note) => void;
}

interface EditorSnapshot {
  title: string;
  content: string;
  noteType: NoteType;
  notebookId: number | null;
  notebookName: string;
  tagsCsv: string;
  colorHex: string;
  isPinned: boolean;
  isFavorite: boolean;
  isPrivate: boolean;
  noteFont: string;
  noteFontSize: number;
  checklistItems: ChecklistItem[];
  attachments: NoteAttachment[];
  sketchPath: string | null;
  smartCardMeta: SmartCardMeta;
  tableData: TableData;
}

const MAX_UNDO_HISTORY = 100;

function createEmptySnapshot(
  defaultType: NoteType,
  defaultFont: string,
  defaultFontSize: number
): EditorSnapshot {
  return {
    title: '',
    content: '',
    noteType: defaultType,
    notebookId: null,
    notebookName: 'Uncategorized',
    tagsCsv: '',
    colorHex: '#FFFFFF',
    isPinned: false,
    isFavorite: false,
    isPrivate: false,
    noteFont: defaultFont,
    noteFontSize: defaultFontSize,
    checklistItems: [],
    attachments: [],
    sketchPath: null,
    smartCardMeta: {
      url: '',
      title: '',
      description: '',
      category: 'Bookmark',
    },
    tableData: {
      rows: 2,
      cols: 2,
      cells: [
        ['', ''],
        ['', ''],
      ],
    },
  };
}

function cloneSnapshot(s: EditorSnapshot): EditorSnapshot {
  return {
    ...s,
    checklistItems: s.checklistItems.map((item) => ({ ...item })),
    attachments: s.attachments.map((att) => ({ ...att })),
    smartCardMeta: { ...s.smartCardMeta },
    tableData: {
      rows: s.tableData.rows,
      cols: s.tableData.cols,
      cells: s.tableData.cells.map((row) => [...row]),
    },
  };
}

function areSnapshotsEqual(a: EditorSnapshot, b: EditorSnapshot): boolean {
  if (a === b) return true;
  if (
    a.title !== b.title ||
    a.content !== b.content ||
    a.noteType !== b.noteType ||
    a.notebookId !== b.notebookId ||
    a.notebookName !== b.notebookName ||
    a.tagsCsv !== b.tagsCsv ||
    a.colorHex !== b.colorHex ||
    a.isPinned !== b.isPinned ||
    a.isFavorite !== b.isFavorite ||
    a.isPrivate !== b.isPrivate ||
    a.noteFont !== b.noteFont ||
    a.noteFontSize !== b.noteFontSize ||
    a.sketchPath !== b.sketchPath
  ) {
    return false;
  }

  if (
    a.smartCardMeta.url !== b.smartCardMeta.url ||
    a.smartCardMeta.title !== b.smartCardMeta.title ||
    a.smartCardMeta.description !== b.smartCardMeta.description ||
    a.smartCardMeta.category !== b.smartCardMeta.category
  ) {
    return false;
  }

  if (a.checklistItems !== b.checklistItems) {
    if (a.checklistItems.length !== b.checklistItems.length) return false;
    for (let i = 0; i < a.checklistItems.length; i++) {
      const x = a.checklistItems[i];
      const y = b.checklistItems[i];
      if (
        x.id !== y.id ||
        x.text !== y.text ||
        x.isChecked !== y.isChecked ||
        x.indentLevel !== y.indentLevel
      ) {
        return false;
      }
    }
  }

  if (a.attachments !== b.attachments) {
    if (a.attachments.length !== b.attachments.length) return false;
    for (let i = 0; i < a.attachments.length; i++) {
      if (a.attachments[i].id !== b.attachments[i].id) return false;
    }
  }

  if (a.tableData !== b.tableData) {
    if (
      a.tableData.rows !== b.tableData.rows ||
      a.tableData.cols !== b.tableData.cols ||
      a.tableData.cells.length !== b.tableData.cells.length
    ) {
      return false;
    }
    for (let r = 0; r < a.tableData.cells.length; r++) {
      const rowA = a.tableData.cells[r];
      const rowB = b.tableData.cells[r];
      if (rowA.length !== rowB.length) return false;
      for (let c = 0; c < rowA.length; c++) {
        if (rowA[c] !== rowB[c]) return false;
      }
    }
  }

  return true;
}

export function NoteEditorScreen({
  noteId,
  initialType = 'TEXT',
  initialNotebookId = null,
  onBack,
  onOpenHistory,
  onOpenInfo,
  onExportNote,
}: NoteEditorScreenProps) {
  const {
    settings,
    isDarkTheme,
    allNotebooks,
    isPrivateSafeUnlocked,
    getNoteById,
    saveNote,
    unlockPrivateSafe,
    setPrivateSafePasscode,
    registerBackHandler,
    emitToast,
  } = useNotes();

  const existingNote = useMemo(
    () => (noteId > 0 ? getNoteById(noteId) : undefined),
    [noteId, getNoteById]
  );

  const [currentNoteId, setCurrentNoteId] = useState<number>(noteId);
  const [draft, setDraft] = useState<EditorSnapshot>(() =>
    createEmptySnapshot(initialType, settings.editorFontFamily, settings.editorFontSizeSp)
  );
  const [editorMode, setEditorMode] = useState<EditorMode>(settings.defaultEditorMode);

  const [showSketchCanvas, setShowSketchCanvas] = useState(
    noteId === 0 && initialType === 'SKETCH'
  );
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showAuthGate, setShowAuthGate] = useState(false);
  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);

  const draftRef = useRef<EditorSnapshot>(draft);
  const historyRef = useRef<{
    past: EditorSnapshot[];
    present: EditorSnapshot;
    future: EditorSnapshot[];
  }>({
    past: [],
    present: cloneSnapshot(draft),
    future: [],
  });
  const pendingBurstBaseRef = useRef<EditorSnapshot | null>(null);
  const textCommitTimerRef = useRef<number | null>(null);
  const hydratedKeyRef = useRef<string | null>(null);

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      past:
        historyRef.current.past.length + (pendingBurstBaseRef.current ? 1 : 0),
      future: historyRef.current.future.length,
    });
  }, []);

  const flushPendingBurst = useCallback(() => {
    if (textCommitTimerRef.current !== null) {
      window.clearTimeout(textCommitTimerRef.current);
      textCommitTimerRef.current = null;
    }
    const base = pendingBurstBaseRef.current;
    if (base) {
      pendingBurstBaseRef.current = null;
      if (!areSnapshotsEqual(base, draftRef.current)) {
        historyRef.current.past.push(base);
        if (historyRef.current.past.length > MAX_UNDO_HISTORY) {
          historyRef.current.past.shift();
        }
        historyRef.current.present = cloneSnapshot(draftRef.current);
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      if (textCommitTimerRef.current !== null) {
        window.clearTimeout(textCommitTimerRef.current);
      }
    };
  }, []);

  const applyDraftChange = useCallback(
    (
      updater: (prev: EditorSnapshot) => EditorSnapshot,
      mode: 'immediate' | 'coalesce' = 'immediate'
    ) => {
      const current = draftRef.current;
      const next = updater(current);
      if (areSnapshotsEqual(current, next)) return;

      if (mode === 'immediate') {
        flushPendingBurst();
        historyRef.current.past.push(cloneSnapshot(current));
        if (historyRef.current.past.length > MAX_UNDO_HISTORY) {
          historyRef.current.past.shift();
        }
        historyRef.current.present = cloneSnapshot(next);
        historyRef.current.future = [];
        draftRef.current = next;
        setDraft(next);
        syncHistoryCounts();
        return;
      }

      if (!pendingBurstBaseRef.current) {
        pendingBurstBaseRef.current = cloneSnapshot(current);
      }
      historyRef.current.future = [];
      draftRef.current = next;
      setDraft(next);
      syncHistoryCounts();

      if (textCommitTimerRef.current !== null) {
        window.clearTimeout(textCommitTimerRef.current);
      }
      textCommitTimerRef.current = window.setTimeout(() => {
        textCommitTimerRef.current = null;
        flushPendingBurst();
        syncHistoryCounts();
      }, 450);
    },
    [flushPendingBurst, syncHistoryCounts]
  );

  const handleUndo = useCallback(() => {
    flushPendingBurst();
    if (historyRef.current.past.length === 0) {
      syncHistoryCounts();
      return;
    }
    const previous = historyRef.current.past.pop()!;
    historyRef.current.future.push(cloneSnapshot(draftRef.current));
    historyRef.current.present = cloneSnapshot(previous);
    const nextView = cloneSnapshot(previous);
    draftRef.current = nextView;
    setDraft(nextView);
    syncHistoryCounts();
  }, [flushPendingBurst, syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    flushPendingBurst();
    if (historyRef.current.future.length === 0) {
      syncHistoryCounts();
      return;
    }
    const next = historyRef.current.future.pop()!;
    historyRef.current.past.push(cloneSnapshot(draftRef.current));
    if (historyRef.current.past.length > MAX_UNDO_HISTORY) {
      historyRef.current.past.shift();
    }
    historyRef.current.present = cloneSnapshot(next);
    const nextView = cloneSnapshot(next);
    draftRef.current = nextView;
    setDraft(nextView);
    syncHistoryCounts();
  }, [flushPendingBurst, syncHistoryCounts]);

  // Hydrate state when opening existing or new note
  useEffect(() => {
    const hydrationKey =
      noteId > 0
        ? `existing:${noteId}:${existingNote ? 'ready' : 'missing'}`
        : `new:${initialType}:${initialNotebookId ?? 'none'}`;

    if (hydratedKeyRef.current === hydrationKey) return;

    if (noteId > 0 && existingNote) {
      hydratedKeyRef.current = hydrationKey;
      setCurrentNoteId(existingNote.id);

      let parsedChecklist: ChecklistItem[] = [];
      try {
        const raw = JSON.parse(existingNote.checklistJson || '[]');
        if (Array.isArray(raw)) parsedChecklist = raw;
      } catch {
        parsedChecklist = [];
      }

      let parsedAttachments: NoteAttachment[] = [];
      try {
        const raw = JSON.parse(existingNote.attachmentsJson || '[]');
        if (Array.isArray(raw)) parsedAttachments = raw;
      } catch {
        parsedAttachments = [];
      }

      let parsedSmartCard: SmartCardMeta = {
        url: '',
        title: '',
        description: '',
        category: 'Bookmark',
      };
      if (existingNote.smartCardMetaJson) {
        try {
          parsedSmartCard = JSON.parse(existingNote.smartCardMetaJson);
        } catch {
          // Keep default
        }
      }

      let parsedTable: TableData = {
        rows: 2,
        cols: 2,
        cells: [
          ['', ''],
          ['', ''],
        ],
      };
      if (existingNote.tableDataJson) {
        try {
          parsedTable = JSON.parse(existingNote.tableDataJson);
        } catch {
          // Keep default
        }
      }

      const linkedNb =
        existingNote.notebookId !== null
          ? allNotebooks.find((item) => item.id === existingNote.notebookId)
          : undefined;

      const initialSnapshot: EditorSnapshot = {
        title: existingNote.title,
        content: existingNote.content,
        noteType: existingNote.type,
        notebookId: linkedNb ? linkedNb.id : existingNote.notebookId,
        notebookName: linkedNb ? linkedNb.name : existingNote.notebookName || 'Uncategorized',
        tagsCsv: existingNote.tagsCsv || '',
        colorHex: linkedNb ? linkedNb.colorHex : existingNote.colorHex || '#FFFFFF',
        isPinned: existingNote.isPinned,
        isFavorite: existingNote.isFavorite,
        isPrivate: existingNote.isPrivate,
        noteFont: existingNote.fontName || settings.editorFontFamily,
        noteFontSize: existingNote.fontSizeSp || settings.editorFontSizeSp,
        checklistItems: parsedChecklist,
        attachments: parsedAttachments,
        sketchPath: existingNote.sketchPath || null,
        smartCardMeta: parsedSmartCard,
        tableData: parsedTable,
      };

      if (textCommitTimerRef.current !== null) {
        window.clearTimeout(textCommitTimerRef.current);
        textCommitTimerRef.current = null;
      }
      pendingBurstBaseRef.current = null;
      historyRef.current = {
        past: [],
        present: cloneSnapshot(initialSnapshot),
        future: [],
      };
      draftRef.current = initialSnapshot;
      setDraft(initialSnapshot);
      setHistoryCounts({ past: 0, future: 0 });

      if (existingNote.isPrivate && !isPrivateSafeUnlocked) {
        setShowAuthGate(true);
      }
    } else if (noteId === 0) {
      hydratedKeyRef.current = hydrationKey;
      setCurrentNoteId(0);

      const randomPalette = ['#EDE7F6', '#E3F2FD', '#E8F5E9', '#FFF3E0', '#FCE4EC'];
      const defaultColor =
        settings.defaultNoteColorMode === 'CHOOSE_COLOR'
          ? settings.chosenDefaultColorHex
          : settings.defaultNoteColorMode === 'THEME'
          ? '#EDE7F6'
          : randomPalette[Math.floor(Math.random() * randomPalette.length)];

      const nb = initialNotebookId
        ? allNotebooks.find((item) => item.id === initialNotebookId)
        : undefined;

      const initialSnapshot = createEmptySnapshot(
        initialType,
        settings.editorFontFamily,
        settings.editorFontSizeSp
      );
      initialSnapshot.colorHex = nb ? nb.colorHex : defaultColor;
      initialSnapshot.notebookId = nb ? nb.id : null;
      initialSnapshot.notebookName = nb ? nb.name : 'Uncategorized';
      if (initialType === 'CHECKLIST') {
        initialSnapshot.checklistItems = [
          { id: crypto.randomUUID(), text: '', isChecked: false, indentLevel: 0 },
        ];
      }

      if (textCommitTimerRef.current !== null) {
        window.clearTimeout(textCommitTimerRef.current);
        textCommitTimerRef.current = null;
      }
      pendingBurstBaseRef.current = null;
      historyRef.current = {
        past: [],
        present: cloneSnapshot(initialSnapshot),
        future: [],
      };
      draftRef.current = initialSnapshot;
      setDraft(initialSnapshot);
      setHistoryCounts({ past: 0, future: 0 });
    }
  }, [
    existingNote,
    noteId,
    initialType,
    initialNotebookId,
    allNotebooks,
    settings.defaultNoteColorMode,
    settings.chosenDefaultColorHex,
    settings.editorFontFamily,
    settings.editorFontSizeSp,
    isPrivateSafeUnlocked,
  ]);

  // Keyboard shortcuts for Undo (Ctrl/Cmd+Z) and Redo (Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y)
  useEffect(() => {
    if (showSketchCanvas || showAuthGate) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      } else if (key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showSketchCanvas, showAuthGate, handleUndo, handleRedo]);

  const {
    title,
    content,
    noteType,
    notebookId,
    notebookName,
    tagsCsv,
    colorHex,
    isPinned,
    isFavorite,
    isPrivate,
    noteFont,
    noteFontSize,
    checklistItems,
    attachments,
    sketchPath,
    smartCardMeta,
    tableData,
  } = draft;

  const canUndo = historyCounts.past > 0;
  const canRedo = historyCounts.future > 0;

  function derivedHasTableText(td: TableData) {
    return td.cells.some((row) => row.some((c) => c.trim().length > 0));
  }

  const buildNotePayload = (): Partial<Note> & { id?: number } => {
    const cur = draftRef.current;
    const derivedType: NoteType =
      cur.checklistItems.length > 0 && cur.noteType === 'TEXT'
        ? 'CHECKLIST'
        : cur.noteType;
    return {
      id: currentNoteId,
      title: cur.title,
      content: cur.content,
      type: derivedType,
      notebookId: cur.notebookId,
      notebookName: cur.notebookName,
      tagsCsv: cur.tagsCsv,
      colorHex: cur.colorHex,
      isPinned: cur.isPinned,
      isFavorite: cur.isFavorite,
      isPrivate: cur.isPrivate,
      checklistJson: JSON.stringify(cur.checklistItems),
      attachmentsJson: JSON.stringify(cur.attachments),
      sketchPath: cur.sketchPath,
      smartCardMetaJson:
        derivedType === 'SMART_CARD' || derivedType === 'LINK_BOOKMARK'
          ? JSON.stringify(cur.smartCardMeta)
          : null,
      tableDataJson: derivedType === 'TABLE' ? JSON.stringify(cur.tableData) : null,
      fontName: cur.noteFont,
      fontSizeSp: cur.noteFontSize,
    };
  };

  const handleSave = (showToast = true): number => {
    flushPendingBurst();
    syncHistoryCounts();
    const cur = draftRef.current;
    const payload = buildNotePayload();
    const hasContent =
      Boolean(cur.title.trim()) ||
      Boolean(cur.content.trim()) ||
      cur.checklistItems.length > 0 ||
      cur.attachments.length > 0 ||
      Boolean(cur.sketchPath) ||
      Boolean(cur.smartCardMeta.url.trim()) ||
      derivedHasTableText(cur.tableData);
    if (!hasContent && currentNoteId === 0) {
      return 0;
    }
    const savedId = saveNote(payload);
    if (savedId > 0 && currentNoteId === 0) {
      setCurrentNoteId(savedId);
    }
    if (showToast) {
      emitToast(currentNoteId === 0 ? 'Note created' : 'Note saved');
    }
    return savedId;
  };

  const handleBack = () => {
    handleSave(false);
    onBack();
  };

  const handleBackRef = useRef(handleBack);
  handleBackRef.current = handleBack;

  useEffect(() => {
    return registerBackHandler(() => {
      if (showAuthGate) {
        onBack();
        return true;
      }
      if (showSketchCanvas) {
        setShowSketchCanvas(false);
        return true;
      }
      if (showColorMenu) {
        setShowColorMenu(false);
        return true;
      }
      handleBackRef.current();
      return true;
    });
  }, [registerBackHandler, showAuthGate, showSketchCanvas, showColorMenu, onBack]);

  const handleFormatAction = (snippet: string, wrapPair?: [string, string]) => {
    const el = contentTextareaRef.current;
    const curContent = draftRef.current.content;
    if (!el) {
      applyDraftChange((prev) => ({ ...prev, content: prev.content + snippet }), 'immediate');
      return;
    }
    const start = el.selectionStart ?? curContent.length;
    const end = el.selectionEnd ?? curContent.length;
    const selected = curContent.slice(start, end);

    let nextText: string;
    let nextCursor: number;
    if (wrapPair && selected.length > 0) {
      nextText =
        curContent.slice(0, start) +
        wrapPair[0] +
        selected +
        wrapPair[1] +
        curContent.slice(end);
      nextCursor = end + wrapPair[0].length + wrapPair[1].length;
    } else {
      nextText = curContent.slice(0, start) + snippet + curContent.slice(end);
      nextCursor = start + snippet.length;
    }
    applyDraftChange((prev) => ({ ...prev, content: nextText }), 'immediate');
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(nextCursor, nextCursor);
    });
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    const added: NoteAttachment[] = [];
    for (const file of Array.from(files)) {
      const dataUrl = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.readAsDataURL(file);
      });
      added.push({
        id: crypto.randomUUID(),
        name: file.name,
        uriOrPath: dataUrl,
        mimeType: file.type || 'application/octet-stream',
        sizeBytes: file.size,
        addedTimestamp: Date.now(),
      });
    }
    applyDraftChange(
      (prev) => ({ ...prev, attachments: [...prev.attachments, ...added] }),
      'immediate'
    );
    emitToast(`Attached ${added.length} file(s)`);
    e.target.value = '';
  };

  const updateTableCell = (r: number, c: number, val: string) => {
    applyDraftChange(
      (prev) => ({
        ...prev,
        tableData: {
          ...prev.tableData,
          cells: prev.tableData.cells.map((row, ri) =>
            ri === r ? row.map((cell, ci) => (ci === c ? val : cell)) : row
          ),
        },
      }),
      'coalesce'
    );
  };

  const addTableRow = () => {
    applyDraftChange(
      (prev) => ({
        ...prev,
        tableData: {
          rows: prev.tableData.rows + 1,
          cols: prev.tableData.cols,
          cells: [...prev.tableData.cells, Array(prev.tableData.cols).fill('')],
        },
      }),
      'immediate'
    );
  };

  const addTableCol = () => {
    applyDraftChange(
      (prev) => ({
        ...prev,
        tableData: {
          rows: prev.tableData.rows,
          cols: prev.tableData.cols + 1,
          cells: prev.tableData.cells.map((row) => [...row, '']),
        },
      }),
      'immediate'
    );
  };

  const selectedNotebook = useMemo(
    () =>
      notebookId !== null
        ? allNotebooks.find((item) => item.id === notebookId)
        : undefined,
    [allNotebooks, notebookId]
  );

  const effectiveColorHex = selectedNotebook ? selectedNotebook.colorHex : colorHex;
  const surfaceColor = resolveNoteCardSurface(effectiveColorHex, isDarkTheme);

  if (showSketchCanvas) {
    return (
      <DrawingCanvas
        initialImageDataUrl={sketchPath}
        onSaveDrawing={(dataUrl) => {
          applyDraftChange(
            (prev) => ({
              ...prev,
              sketchPath: dataUrl,
              noteType: prev.noteType === 'TEXT' ? 'SKETCH' : prev.noteType,
            }),
            'immediate'
          );
          setShowSketchCanvas(false);
          emitToast('Sketch saved to note');
        }}
        onCancel={() => setShowSketchCanvas(false)}
      />
    );
  }

  return (
    <div
      style={{ backgroundColor: surfaceColor }}
      className="flex h-full flex-col text-[#1C1833] dark:text-[#F0EBF9] transition-colors"
    >
      {/* Top App Bar */}
      <header className="relative flex flex-wrap items-center justify-between gap-2 border-b border-black/10 dark:border-white/10 px-3 sm:px-4 py-2.5 sm:py-3">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={handleBack}
            className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            title="Save and Back"
            aria-label="Save and Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <span className="font-display text-sm font-semibold truncate">
            {title.trim() || 'New Note'}
          </span>
        </div>

        <div className="flex w-full sm:w-auto flex-wrap items-center justify-between sm:justify-end gap-1">
          <div className="flex items-center gap-0.5 rounded-xl border border-black/10 dark:border-white/15 bg-white/50 dark:bg-black/20 p-0.5 mr-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!canUndo}
              className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-opacity"
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={!canRedo}
              className="rounded-lg p-1.5 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-35 disabled:pointer-events-none transition-opacity"
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
            >
              <Redo2 className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              applyDraftChange((prev) => ({ ...prev, isPinned: !prev.isPinned }), 'immediate')
            }
            className={`rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10 ${
              isPinned ? 'text-[#673AB7] dark:text-[#B388FF]' : ''
            }`}
            title={isPinned ? 'Unpin' : 'Pin Note'}
          >
            <Pin className={`h-4 w-4 ${isPinned ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() =>
              applyDraftChange(
                (prev) => ({ ...prev, isFavorite: !prev.isFavorite }),
                'immediate'
              )
            }
            className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
            title={isFavorite ? 'Remove favorite' : 'Mark favorite'}
          >
            <Star
              className={`h-4 w-4 ${
                isFavorite ? 'fill-amber-400 text-amber-500' : ''
              }`}
            />
          </button>

          {!selectedNotebook && (
            <div className="sm:relative">
              <button
                type="button"
                onClick={() => setShowColorMenu((v) => !v)}
                className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
                title="Note Color"
              >
                <Palette className="h-4 w-4" />
              </button>
              {showColorMenu && (
                <>
                  <div
                    className="fixed inset-0 z-20"
                    onClick={() => setShowColorMenu(false)}
                    aria-hidden="true"
                  />
                  <div className="absolute left-3 right-3 top-full mt-1.5 mx-auto w-fit max-w-[calc(100vw-1.5rem)] sm:left-auto sm:right-0 sm:top-10 sm:mt-0 sm:w-48 z-30 grid grid-cols-5 gap-2 rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#1E1835] p-3 shadow-xl">
                    {NOTE_COLORS_LIGHT.map((swatch) => (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() => {
                          applyDraftChange(
                            (prev) => ({ ...prev, colorHex: swatch.hex }),
                            'immediate'
                          );
                          setShowColorMenu(false);
                        }}
                        style={{ backgroundColor: swatch.hex }}
                        className={`h-7 w-7 rounded-full border ${
                          colorHex.toUpperCase() === swatch.hex
                            ? 'ring-2 ring-[#7C4DFF] border-[#7C4DFF]'
                            : 'border-black/15'
                        }`}
                        title={swatch.name}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              const next = editorMode === 'BASIC' ? 'ADVANCED' : 'BASIC';
              setEditorMode(next);
              emitToast(`Switched to ${next} Editor`);
            }}
            className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-semibold hover:bg-black/5 dark:hover:bg-white/10"
            title="Toggle Basic / Advanced Editor"
          >
            <Code2 className="h-4 w-4" />
            <span className="hidden sm:inline">{editorMode}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const id = handleSave(false);
              if (id > 0) onOpenHistory(id);
              else emitToast('Save the note first to view history');
            }}
            className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
            title="Version History"
          >
            <History className="h-4 w-4" />
          </button>

          {existingNote && (
            <>
              <button
                type="button"
                onClick={() => onOpenInfo(existingNote)}
                className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
                title="Note Info"
              >
                <Info className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onExportNote(existingNote)}
                className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
                title="Export Note"
              >
                <Download className="h-4 w-4" />
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => handleSave(true)}
            className="ml-1 flex items-center gap-1.5 rounded-xl bg-[#673AB7] hover:bg-[#5E35B1] px-3.5 py-1.5 text-xs font-semibold text-white"
          >
            <Check className="h-4 w-4" />
            <span>Save</span>
          </button>
        </div>
      </header>

      {/* Metadata Controls Row */}
      <div className="flex flex-wrap items-center gap-2 border-b border-black/10 dark:border-white/10 px-3 sm:px-6 py-2.5 text-xs">
        <label
          style={
            selectedNotebook
              ? { borderColor: `${selectedNotebook.colorHex}80` }
              : undefined
          }
          className="flex items-center gap-1.5 rounded-lg border border-black/10 dark:border-white/15 bg-white/60 dark:bg-black/20 px-2.5 py-1.5 max-w-full min-w-0"
        >
          <Folder
            className="h-3.5 w-3.5 shrink-0"
            style={{
              color: selectedNotebook
                ? resolveAccentForText(selectedNotebook.colorHex, isDarkTheme)
                : '#7C4DFF',
            }}
          />
          <select
            value={notebookId ?? ''}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : null;
              const found = allNotebooks.find((n) => n.id === id);
              applyDraftChange(
                (prev) => ({
                  ...prev,
                  notebookId: id,
                  notebookName: found ? found.name : 'Uncategorized',
                  colorHex: found ? found.colorHex : '#FFFFFF',
                }),
                'immediate'
              );
            }}
            className="bg-transparent font-medium focus:outline-none max-w-[140px] sm:max-w-[200px] truncate"
          >
            <option value="" className="text-black">
              Uncategorized
            </option>
            {allNotebooks.map((nb) => (
              <option key={nb.id} value={nb.id} className="text-black">
                {nb.name}
              </option>
            ))}
          </select>
        </label>

        <select
          value={noteType}
          onChange={(e) => {
            const nextType = e.target.value as NoteType;
            applyDraftChange(
              (prev) => ({
                ...prev,
                noteType: nextType,
                checklistItems:
                  nextType === 'CHECKLIST' && prev.checklistItems.length === 0
                    ? [
                        {
                          id: crypto.randomUUID(),
                          text: '',
                          isChecked: false,
                          indentLevel: 0,
                        },
                      ]
                    : prev.checklistItems,
              }),
              'immediate'
            );
          }}
          aria-label="Note type"
          className="max-w-full rounded-lg border border-black/10 dark:border-white/15 bg-white/60 dark:bg-black/20 px-2.5 py-1.5 font-medium focus:outline-none"
        >
          {(Object.keys(NOTE_TYPE_LABELS) as NoteType[]).map((t) => (
            <option key={t} value={t} className="text-black">
              {NOTE_TYPE_LABELS[t]}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5 rounded-lg border border-black/10 dark:border-white/15 bg-white/60 dark:bg-black/20 px-2.5 py-1.5 flex-1 min-w-[140px] max-w-full sm:max-w-xs">
          <TagIcon className="h-3.5 w-3.5 text-[#7C4DFF] shrink-0" />
          <input
            type="text"
            value={tagsCsv}
            onChange={(e) =>
              applyDraftChange(
                (prev) => ({ ...prev, tagsCsv: e.target.value }),
                'coalesce'
              )
            }
            placeholder="Tags (comma-separated)..."
            className="w-full min-w-0 bg-transparent focus:outline-none placeholder:text-[#4A4458]/60 dark:placeholder:text-[#C8C0DD]/60"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            const next = !isPrivate;
            applyDraftChange((prev) => ({ ...prev, isPrivate: next }), 'immediate');
            emitToast(next ? 'Moved to PrivateSafe' : 'Removed from PrivateSafe');
          }}
          className={`ml-auto shrink-0 flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 font-semibold transition-colors ${
            isPrivate
              ? 'border-[#7C4DFF] bg-[#EDE7F6] dark:bg-[#282046] text-[#311B92] dark:text-[#EDE7F6]'
              : 'border-black/10 dark:border-white/15 bg-white/60 dark:bg-black/20'
          }`}
        >
          {isPrivate ? (
            <Lock className="h-3.5 w-3.5 text-[#7C4DFF]" />
          ) : (
            <LockOpen className="h-3.5 w-3.5" />
          )}
          <span>{isPrivate ? 'PrivateSafe' : 'Public'}</span>
        </button>
      </div>

      {/* Main Editor Workspace */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-5">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Title */}
          <input
            type="text"
            value={title}
            onChange={(e) =>
              applyDraftChange(
                (prev) => ({ ...prev, title: e.target.value }),
                'coalesce'
              )
            }
            placeholder="Note Title"
            style={{ fontFamily: getCssFontFamily(noteFont) }}
            className="w-full bg-transparent text-2xl sm:text-3xl font-bold tracking-tight placeholder:text-[#4A4458]/40 dark:placeholder:text-[#C8C0DD]/40 focus:outline-none"
          />

          {/* Smart Card / Bookmark Editor */}
          {(noteType === 'SMART_CARD' || noteType === 'LINK_BOOKMARK') && (
            <div className="rounded-2xl border border-black/10 dark:border-white/15 bg-white/70 dark:bg-black/20 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-[#673AB7] dark:text-[#D1C4E9]">
                  {noteType === 'SMART_CARD' ? 'Smart Card' : 'Link Bookmark'}
                </span>
                {smartCardMeta.url && (
                  <a
                    href={
                      smartCardMeta.url.startsWith('http')
                        ? smartCardMeta.url
                        : `https://${smartCardMeta.url}`
                    }
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1 text-xs font-semibold text-[#673AB7] dark:text-[#D1C4E9] hover:underline"
                  >
                    <span>Open Link</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="url"
                  value={smartCardMeta.url}
                  onChange={(e) =>
                    applyDraftChange(
                      (prev) => ({
                        ...prev,
                        smartCardMeta: { ...prev.smartCardMeta, url: e.target.value },
                      }),
                      'coalesce'
                    )
                  }
                  placeholder="https://example.com"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
                <input
                  type="text"
                  value={smartCardMeta.category}
                  onChange={(e) =>
                    applyDraftChange(
                      (prev) => ({
                        ...prev,
                        smartCardMeta: { ...prev.smartCardMeta, category: e.target.value },
                      }),
                      'coalesce'
                    )
                  }
                  placeholder="Category (Article, Tool, Reference)"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
                <input
                  type="text"
                  value={smartCardMeta.title}
                  onChange={(e) =>
                    applyDraftChange(
                      (prev) => ({
                        ...prev,
                        smartCardMeta: { ...prev.smartCardMeta, title: e.target.value },
                      }),
                      'coalesce'
                    )
                  }
                  placeholder="Card Title"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
                <input
                  type="text"
                  value={smartCardMeta.description}
                  onChange={(e) =>
                    applyDraftChange(
                      (prev) => ({
                        ...prev,
                        smartCardMeta: {
                          ...prev.smartCardMeta,
                          description: e.target.value,
                        },
                      }),
                      'coalesce'
                    )
                  }
                  placeholder="Short description"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Table Editor */}
          {noteType === 'TABLE' && (
            <div className="rounded-2xl border border-black/10 dark:border-white/15 bg-white/70 dark:bg-black/20 p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-[#673AB7] dark:text-[#D1C4E9] tabular-nums">
                  Table ({tableData.rows} × {tableData.cols})
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={addTableRow}
                    className="rounded-lg border border-black/10 dark:border-white/15 px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    + Row
                  </button>
                  <button
                    type="button"
                    onClick={addTableCol}
                    className="rounded-lg border border-black/10 dark:border-white/15 px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:hover:bg-white/10"
                  >
                    + Column
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-sm">
                  <tbody>
                    {tableData.cells.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td
                            key={ci}
                            className="border border-black/15 dark:border-white/15 p-0"
                          >
                            <input
                              type="text"
                              value={cell}
                              onChange={(e) => updateTableCell(ri, ci, e.target.value)}
                              placeholder={`R${ri + 1}C${ci + 1}`}
                              className="w-full min-w-[100px] bg-transparent px-2.5 py-2 focus:bg-white/50 dark:focus:bg-white/5 focus:outline-none"
                            />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Sketch Preview */}
          {sketchPath && (
            <div className="rounded-2xl border border-black/10 dark:border-white/15 bg-white p-3">
              <div className="flex items-center justify-between mb-2 text-xs text-[#4A4458]">
                <span className="font-semibold">Attached Sketch</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowSketchCanvas(true)}
                    className="flex items-center gap-1 font-semibold text-[#673AB7] hover:underline"
                  >
                    <Paintbrush className="h-3.5 w-3.5" />
                    <span>Edit Sketch</span>
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyDraftChange((prev) => ({ ...prev, sketchPath: null }), 'immediate')
                    }
                    className="flex items-center gap-1 font-semibold text-red-600 hover:underline"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
              <img
                src={sketchPath}
                alt="Sketch"
                className="max-h-72 w-full rounded-xl object-contain bg-white"
              />
            </div>
          )}

          {/* Checklist Section */}
          {(checklistItems.length > 0 || noteType === 'CHECKLIST') && (
            <div className="rounded-2xl border border-black/10 dark:border-white/15 bg-white/60 dark:bg-black/20 p-4 space-y-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-[#673AB7] dark:text-[#D1C4E9]">
                  Checklist ({checklistItems.filter((i) => i.isChecked).length}/
                  {checklistItems.length})
                </span>
                <button
                  type="button"
                  onClick={() =>
                    applyDraftChange(
                      (prev) => ({
                        ...prev,
                        checklistItems: [
                          ...prev.checklistItems,
                          {
                            id: crypto.randomUUID(),
                            text: '',
                            isChecked: false,
                            indentLevel: 0,
                          },
                        ],
                      }),
                      'immediate'
                    )
                  }
                  className="flex items-center gap-1 text-xs font-semibold text-[#673AB7] dark:text-[#D1C4E9] hover:underline"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add item</span>
                </button>
              </div>

              {checklistItems.map((item, idx) => (
                <div
                  key={item.id}
                  style={{ paddingLeft: `${item.indentLevel * 20}px` }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="checkbox"
                    checked={item.isChecked}
                    onChange={(e) =>
                      applyDraftChange(
                        (prev) => ({
                          ...prev,
                          checklistItems: prev.checklistItems.map((c, i) =>
                            i === idx ? { ...c, isChecked: e.target.checked } : c
                          ),
                        }),
                        'immediate'
                      )
                    }
                    className="h-4 w-4 rounded accent-[#673AB7]"
                  />
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) =>
                      applyDraftChange(
                        (prev) => ({
                          ...prev,
                          checklistItems: prev.checklistItems.map((c, i) =>
                            i === idx ? { ...c, text: e.target.value } : c
                          ),
                        }),
                        'coalesce'
                      )
                    }
                    placeholder="Checklist item..."
                    className={`flex-1 bg-transparent py-1 text-sm focus:outline-none ${
                      item.isChecked ? 'line-through opacity-55' : ''
                    }`}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      applyDraftChange(
                        (prev) => ({
                          ...prev,
                          checklistItems: prev.checklistItems.map((c, i) =>
                            i === idx
                              ? { ...c, indentLevel: Math.max(0, c.indentLevel - 1) }
                              : c
                          ),
                        }),
                        'immediate'
                      )
                    }
                    className="rounded p-1 opacity-60 hover:opacity-100"
                    title="Outdent"
                  >
                    <Outdent className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyDraftChange(
                        (prev) => ({
                          ...prev,
                          checklistItems: prev.checklistItems.map((c, i) =>
                            i === idx
                              ? { ...c, indentLevel: Math.min(3, c.indentLevel + 1) }
                              : c
                          ),
                        }),
                        'immediate'
                      )
                    }
                    className="rounded p-1 opacity-60 hover:opacity-100"
                    title="Indent"
                  >
                    <Indent className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      applyDraftChange(
                        (prev) => ({
                          ...prev,
                          checklistItems: prev.checklistItems.filter((_, i) => i !== idx),
                        }),
                        'immediate'
                      )
                    }
                    className="rounded p-1 opacity-60 hover:opacity-100 text-red-600"
                    title="Remove item"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Code Header */}
          {noteType === 'CODE' && (
            <div className="flex items-center gap-2 text-xs font-mono text-[#673AB7] dark:text-[#D1C4E9]">
              <Terminal className="h-4 w-4" />
              <span>Code Snippet Mode</span>
            </div>
          )}

          {/* Content Body */}
          <textarea
            ref={contentTextareaRef}
            value={content}
            onChange={(e) =>
              applyDraftChange(
                (prev) => ({ ...prev, content: e.target.value }),
                'coalesce'
              )
            }
            spellCheck={settings.spellCheckEnabled}
            placeholder="Start typing your note here..."
            rows={14}
            style={{
              fontFamily:
                noteType === 'CODE'
                  ? "'JetBrains Mono', ui-monospace, monospace"
                  : getCssFontFamily(noteFont),
              fontSize: `${noteFontSize}px`,
            }}
            className={`w-full resize-y bg-transparent leading-relaxed placeholder:text-[#4A4458]/40 dark:placeholder:text-[#C8C0DD]/40 focus:outline-none ${
              noteType === 'CODE'
                ? 'rounded-xl border border-black/10 dark:border-white/15 bg-black/5 dark:bg-black/30 p-4'
                : ''
            }`}
          />

          {/* Attachments List */}
          {attachments.length > 0 && (
            <div className="space-y-2 pt-2">
              <div className="text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] tabular-nums">
                Attachments ({attachments.length})
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {attachments.map((att) => {
                  const isImage = att.mimeType.startsWith('image/');
                  const isAudio = att.mimeType.startsWith('audio/');
                  return (
                    <div
                      key={att.id}
                      className="rounded-xl border border-black/10 dark:border-white/15 bg-white/70 dark:bg-black/25 p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <a
                          href={att.uriOrPath}
                          download={att.name}
                          className="flex items-center gap-2 min-w-0 text-xs font-semibold text-[#673AB7] dark:text-[#D1C4E9] hover:underline"
                        >
                          <Paperclip className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{att.name}</span>
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            applyDraftChange(
                              (prev) => ({
                                ...prev,
                                attachments: prev.attachments.filter((a) => a.id !== att.id),
                              }),
                              'immediate'
                            )
                          }
                          className="rounded p-1 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                          title="Remove attachment"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                      {isImage && att.uriOrPath && (
                        <img
                          src={att.uriOrPath}
                          alt={att.name}
                          className="max-h-40 w-full rounded-lg object-cover"
                        />
                      )}
                      {isAudio && att.uriOrPath && (
                        <audio controls src={att.uriOrPath} className="w-full h-8" />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Rich Formatting Toolbar */}
      <RichFormattingToolbar
        editorMode={editorMode}
        currentFont={noteFont}
        currentFontSizeSp={noteFontSize}
        onFormatAction={handleFormatAction}
        onFontChange={(newFont) => {
          applyDraftChange((prev) => ({ ...prev, noteFont: newFont }), 'immediate');
          emitToast(`Font: ${newFont}`);
        }}
        onFontSizeChange={(newSize) =>
          applyDraftChange((prev) => ({ ...prev, noteFontSize: newSize }), 'coalesce')
        }
        onAddAttachment={() => fileInputRef.current?.click()}
        onOpenSketch={() => setShowSketchCanvas(true)}
      />

      <input
        ref={fileInputRef}
        type="file"
        multiple
        onChange={handleFilesSelected}
        className="hidden"
      />

      {showAuthGate && (
        <PrivateSafeAuthDialog
          isSetPasscodeMode={!settings.privateSafePasscode}
          onConfirm={(code) => {
            if (!settings.privateSafePasscode) {
              setPrivateSafePasscode(code);
              setShowAuthGate(false);
              return true;
            }
            const ok = unlockPrivateSafe(code);
            if (ok) setShowAuthGate(false);
            return ok;
          }}
          onDismiss={() => {
            setShowAuthGate(false);
            onBack();
          }}
        />
      )}
    </div>
  );
}
