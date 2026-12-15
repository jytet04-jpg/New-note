import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  Shield,
  Star,
  Tag as TagIcon,
  Terminal,
  Trash2,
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
    emitToast,
  } = useNotes();

  const existingNote = useMemo(
    () => (noteId > 0 ? getNoteById(noteId) : undefined),
    [noteId, getNoteById]
  );

  const [currentNoteId, setCurrentNoteId] = useState<number>(noteId);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [noteType, setNoteType] = useState<NoteType>(initialType);
  const [notebookId, setNotebookId] = useState<number | null>(null);
  const [notebookName, setNotebookName] = useState('Uncategorized');
  const [tagsCsv, setTagsCsv] = useState('');
  const [colorHex, setColorHex] = useState('#FFFFFF');
  const [isPinned, setIsPinned] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [editorMode, setEditorMode] = useState<EditorMode>(settings.defaultEditorMode);
  const [noteFont, setNoteFont] = useState(settings.editorFontFamily);
  const [noteFontSize, setNoteFontSize] = useState(settings.editorFontSizeSp);
  const [checklistItems, setChecklistItems] = useState<ChecklistItem[]>([]);
  const [attachments, setAttachments] = useState<NoteAttachment[]>([]);
  const [sketchPath, setSketchPath] = useState<string | null>(null);
  const [smartCardMeta, setSmartCardMeta] = useState<SmartCardMeta>({
    url: '',
    title: '',
    description: '',
    category: 'Bookmark',
  });
  const [tableData, setTableData] = useState<TableData>({
    rows: 2,
    cols: 2,
    cells: [
      ['', ''],
      ['', ''],
    ],
  });

  const [showSketchCanvas, setShowSketchCanvas] = useState(
    noteId === 0 && initialType === 'SKETCH'
  );
  const [showColorMenu, setShowColorMenu] = useState(false);
  const [showAuthGate, setShowAuthGate] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Hydrate state when opening existing or new note
  useEffect(() => {
    if (existingNote) {
      setCurrentNoteId(existingNote.id);
      setTitle(existingNote.title);
      setContent(existingNote.content);
      setNoteType(existingNote.type);
      setNotebookId(existingNote.notebookId);
      setNotebookName(existingNote.notebookName || 'Uncategorized');
      setTagsCsv(existingNote.tagsCsv || '');
      setColorHex(existingNote.colorHex || '#FFFFFF');
      setIsPinned(existingNote.isPinned);
      setIsFavorite(existingNote.isFavorite);
      setIsPrivate(existingNote.isPrivate);
      setNoteFont(existingNote.fontName || settings.editorFontFamily);
      setNoteFontSize(existingNote.fontSizeSp || settings.editorFontSizeSp);
      setSketchPath(existingNote.sketchPath || null);

      if (existingNote.isPrivate && !isPrivateSafeUnlocked) {
        setShowAuthGate(true);
      }

      try {
        const parsedChecklist = JSON.parse(existingNote.checklistJson || '[]');
        setChecklistItems(Array.isArray(parsedChecklist) ? parsedChecklist : []);
      } catch {
        setChecklistItems([]);
      }

      try {
        const parsedAtt = JSON.parse(existingNote.attachmentsJson || '[]');
        setAttachments(Array.isArray(parsedAtt) ? parsedAtt : []);
      } catch {
        setAttachments([]);
      }

      if (existingNote.smartCardMetaJson) {
        try {
          setSmartCardMeta(JSON.parse(existingNote.smartCardMetaJson));
        } catch {
          // Keep default
        }
      }

      if (existingNote.tableDataJson) {
        try {
          setTableData(JSON.parse(existingNote.tableDataJson));
        } catch {
          // Keep default
        }
      }
    } else if (noteId === 0 && currentNoteId === 0) {
      const randomPalette = ['#EDE7F6', '#E3F2FD', '#E8F5E9', '#FFF3E0', '#FCE4EC'];
      const defaultColor =
        settings.defaultNoteColorMode === 'CHOOSE_COLOR'
          ? settings.chosenDefaultColorHex
          : settings.defaultNoteColorMode === 'THEME'
          ? '#EDE7F6'
          : randomPalette[Math.floor(Math.random() * randomPalette.length)];
      setColorHex(defaultColor);
      setNoteType(initialType);
      if (initialNotebookId) {
        const nb = allNotebooks.find((item) => item.id === initialNotebookId);
        if (nb) {
          setNotebookId(nb.id);
          setNotebookName(nb.name);
        }
      } else {
        setNotebookId(null);
        setNotebookName('Uncategorized');
      }
      if (initialType === 'CHECKLIST') {
        setChecklistItems([
          { id: crypto.randomUUID(), text: '', isChecked: false, indentLevel: 0 },
        ]);
      }
    }
  }, [existingNote?.id, noteId, currentNoteId, initialType, initialNotebookId, allNotebooks]);

  const buildNotePayload = (): Partial<Note> & { id?: number } => {
    const derivedType: NoteType =
      checklistItems.length > 0 && noteType === 'TEXT' ? 'CHECKLIST' : noteType;
    return {
      id: currentNoteId,
      title,
      content,
      type: derivedType,
      notebookId,
      notebookName,
      tagsCsv,
      colorHex,
      isPinned,
      isFavorite,
      isPrivate,
      checklistJson: JSON.stringify(checklistItems),
      attachmentsJson: JSON.stringify(attachments),
      sketchPath,
      smartCardMetaJson:
        derivedType === 'SMART_CARD' || derivedType === 'LINK_BOOKMARK'
          ? JSON.stringify(smartCardMeta)
          : null,
      tableDataJson: derivedType === 'TABLE' ? JSON.stringify(tableData) : null,
      fontName: noteFont,
      fontSizeSp: noteFontSize,
    };
  };

  const handleSave = (showToast = true): number => {
    const payload = buildNotePayload();
    const hasContent =
      Boolean(title.trim()) ||
      Boolean(content.trim()) ||
      checklistItems.length > 0 ||
      attachments.length > 0 ||
      Boolean(sketchPath) ||
      Boolean(smartCardMeta.url.trim()) ||
      derivedHasTableText(tableData);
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

  function derivedHasTableText(td: TableData) {
    return td.cells.some((row) => row.some((c) => c.trim().length > 0));
  }

  const handleBack = () => {
    handleSave(false);
    onBack();
  };

  const handleFormatAction = (snippet: string, wrapPair?: [string, string]) => {
    const el = contentTextareaRef.current;
    if (!el) {
      setContent((prev) => prev + snippet);
      return;
    }
    const start = el.selectionStart ?? content.length;
    const end = el.selectionEnd ?? content.length;
    const selected = content.slice(start, end);

    let nextText: string;
    let nextCursor: number;
    if (wrapPair && selected.length > 0) {
      nextText =
        content.slice(0, start) +
        wrapPair[0] +
        selected +
        wrapPair[1] +
        content.slice(end);
      nextCursor = end + wrapPair[0].length + wrapPair[1].length;
    } else {
      nextText = content.slice(0, start) + snippet + content.slice(end);
      nextCursor = start + snippet.length;
    }
    setContent(nextText);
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
    setAttachments((prev) => [...prev, ...added]);
    emitToast(`Attached ${added.length} file(s)`);
    e.target.value = '';
  };

  const updateTableCell = (r: number, c: number, val: string) => {
    setTableData((prev) => ({
      ...prev,
      cells: prev.cells.map((row, ri) =>
        ri === r ? row.map((cell, ci) => (ci === c ? val : cell)) : row
      ),
    }));
  };

  const addTableRow = () => {
    setTableData((prev) => ({
      rows: prev.rows + 1,
      cols: prev.cols,
      cells: [...prev.cells, Array(prev.cols).fill('')],
    }));
  };

  const addTableCol = () => {
    setTableData((prev) => ({
      rows: prev.rows,
      cols: prev.cols + 1,
      cells: prev.cells.map((row) => [...row, '']),
    }));
  };

  const surfaceColor = resolveNoteCardSurface(colorHex, isDarkTheme);

  if (showSketchCanvas) {
    return (
      <DrawingCanvas
        initialImageDataUrl={sketchPath}
        onSaveDrawing={(dataUrl) => {
          setSketchPath(dataUrl);
          setNoteType((t) => (t === 'TEXT' ? 'SKETCH' : t));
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
          <button
            type="button"
            onClick={() => setIsPinned((v) => !v)}
            className={`rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10 ${
              isPinned ? 'text-[#673AB7] dark:text-[#B388FF]' : ''
            }`}
            title={isPinned ? 'Unpin' : 'Pin Note'}
          >
            <Pin className={`h-4 w-4 ${isPinned ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setIsFavorite((v) => !v)}
            className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
            title={isFavorite ? 'Remove favorite' : 'Mark favorite'}
          >
            <Star
              className={`h-4 w-4 ${
                isFavorite ? 'fill-amber-400 text-amber-500' : ''
              }`}
            />
          </button>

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
                        setColorHex(swatch.hex);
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
        <label className="flex items-center gap-1.5 rounded-lg border border-black/10 dark:border-white/15 bg-white/60 dark:bg-black/20 px-2.5 py-1.5 max-w-full min-w-0">
          <Folder className="h-3.5 w-3.5 text-[#7C4DFF] shrink-0" />
          <select
            value={notebookId ?? ''}
            onChange={(e) => {
              const id = e.target.value ? Number(e.target.value) : null;
              setNotebookId(id);
              const found = allNotebooks.find((n) => n.id === id);
              setNotebookName(found ? found.name : 'Uncategorized');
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
            setNoteType(nextType);
            if (nextType === 'CHECKLIST' && checklistItems.length === 0) {
              setChecklistItems([
                { id: crypto.randomUUID(), text: '', isChecked: false, indentLevel: 0 },
              ]);
            }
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
            onChange={(e) => setTagsCsv(e.target.value)}
            placeholder="Tags (comma-separated)..."
            className="w-full min-w-0 bg-transparent focus:outline-none placeholder:text-[#4A4458]/60 dark:placeholder:text-[#C8C0DD]/60"
          />
        </div>

        <button
          type="button"
          onClick={() => {
            const next = !isPrivate;
            setIsPrivate(next);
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
            onChange={(e) => setTitle(e.target.value)}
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
                    setSmartCardMeta((prev) => ({ ...prev, url: e.target.value }))
                  }
                  placeholder="https://example.com"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
                <input
                  type="text"
                  value={smartCardMeta.category}
                  onChange={(e) =>
                    setSmartCardMeta((prev) => ({ ...prev, category: e.target.value }))
                  }
                  placeholder="Category (Article, Tool, Reference)"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
                <input
                  type="text"
                  value={smartCardMeta.title}
                  onChange={(e) =>
                    setSmartCardMeta((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="Card Title"
                  className="rounded-xl border border-black/10 dark:border-white/15 bg-white/80 dark:bg-[#18132B] px-3 py-2 text-sm focus:outline-none"
                />
                <input
                  type="text"
                  value={smartCardMeta.description}
                  onChange={(e) =>
                    setSmartCardMeta((prev) => ({ ...prev, description: e.target.value }))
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
                    onClick={() => setSketchPath(null)}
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
                    setChecklistItems((prev) => [
                      ...prev,
                      { id: crypto.randomUUID(), text: '', isChecked: false, indentLevel: 0 },
                    ])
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
                      setChecklistItems((prev) =>
                        prev.map((c, i) =>
                          i === idx ? { ...c, isChecked: e.target.checked } : c
                        )
                      )
                    }
                    className="h-4 w-4 rounded accent-[#673AB7]"
                  />
                  <input
                    type="text"
                    value={item.text}
                    onChange={(e) =>
                      setChecklistItems((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, text: e.target.value } : c))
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
                      setChecklistItems((prev) =>
                        prev.map((c, i) =>
                          i === idx
                            ? { ...c, indentLevel: Math.max(0, c.indentLevel - 1) }
                            : c
                        )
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
                      setChecklistItems((prev) =>
                        prev.map((c, i) =>
                          i === idx
                            ? { ...c, indentLevel: Math.min(3, c.indentLevel + 1) }
                            : c
                        )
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
                      setChecklistItems((prev) => prev.filter((_, i) => i !== idx))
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
            onChange={(e) => setContent(e.target.value)}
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
                            setAttachments((prev) => prev.filter((a) => a.id !== att.id))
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
          setNoteFont(newFont);
          emitToast(`Font: ${newFont}`);
        }}
        onFontSizeChange={(newSize) => setNoteFontSize(newSize)}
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
