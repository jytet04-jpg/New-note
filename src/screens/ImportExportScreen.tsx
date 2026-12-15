import React, { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileUp,
  FolderInput,
  HardDriveUpload,
  Lock,
  Menu,
  ShieldCheck,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { useNotes } from '../context/NotesContext';
import { ExportModal } from '../components/ExportModal';
import { PrivateSafeAuthDialog } from '../components/PrivateSafeAuthDialog';
import { executeExport } from '../services/exportService';
import { buildMigrationSampleMarkdown, parseContentToNotes } from '../services/importService';
import { Note } from '../types/models';

interface ImportExportScreenProps {
  onOpenDrawer: () => void;
}

const IMPORT_SOURCES = [
  'Evernote (.enex)',
  'Markdown (.md)',
  'HTML (.html)',
  'Plain Text (.txt)',
  'Google Keep (JSON)',
  'OneNote Export',
  'Pocket Bookmarks',
  'Zoho Notebook',
  'InkPad Backup (.json)',
] as const;

export function ImportExportScreen({ onOpenDrawer }: ImportExportScreenProps) {
  const {
    rawNotes,
    archivedNotes,
    privateNotes,
    trashNotes,
    isPrivateSafeUnlocked,
    allNotebooks,
    allTags,
    settings,
    importFiles,
    importLocalNotes,
    restoreFullBackupJson,
    unlockPrivateSafe,
    setPrivateSafePasscode,
    registerBackHandler,
    emitToast,
  } = useNotes();

  const [targetNotebookName, setTargetNotebookName] = useState('Imported Notes');
  const [isImportingFiles, setIsImportingFiles] = useState(false);
  const [isCreatingBackup, setIsCreatingBackup] = useState(false);
  const [showExportModal, setShowExportModal] = useState(false);
  const [includePrivateInBackup, setIncludePrivateInBackup] = useState(true);
  const [includeTrashInBackup, setIncludeTrashInBackup] = useState(true);
  const [showBackupAuthDialog, setShowBackupAuthDialog] = useState(false);
  const [showCenterAuthDialog, setShowCenterAuthDialog] = useState(false);

  const exportableNotes = React.useMemo(
    () => [
      ...rawNotes,
      ...archivedNotes,
      ...(isPrivateSafeUnlocked ? privateNotes : []),
    ],
    [rawNotes, archivedNotes, privateNotes, isPrivateSafeUnlocked]
  );

  // Import Wizard state
  const [showWizard, setShowWizard] = useState(false);
  const [wizardSource, setWizardSource] = useState<string>(IMPORT_SOURCES[0]);
  const [wizardNotebook, setWizardNotebook] = useState('Migrated Notes');
  const [wizardCount, setWizardCount] = useState(3);
  const [wizardPreview, setWizardPreview] = useState<Partial<Note>[] | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const accent = settings.accentColorHex || '#7C4DFF';

  useEffect(() => {
    return registerBackHandler(() => {
      if (showBackupAuthDialog) {
        setShowBackupAuthDialog(false);
        return true;
      }
      if (showCenterAuthDialog) {
        setShowCenterAuthDialog(false);
        return true;
      }
      if (showExportModal) {
        setShowExportModal(false);
        return true;
      }
      if (showWizard) {
        setShowWizard(false);
        return true;
      }
      return false;
    });
  }, [
    registerBackHandler,
    showBackupAuthDialog,
    showCenterAuthDialog,
    showExportModal,
    showWizard,
  ]);

  const handleMultiFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setIsImportingFiles(true);
    try {
      await importFiles(files, targetNotebookName.trim() || 'Imported Notes');
    } catch {
      emitToast('Could not parse one or more selected files');
    } finally {
      setIsImportingFiles(false);
      e.target.value = '';
    }
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      restoreFullBackupJson(text);
    } catch {
      emitToast('Invalid JSON backup file');
    } finally {
      e.target.value = '';
    }
  };

  const runFullJsonBackup = async (privateUnlockedNow: boolean) => {
    const canIncludePrivate = includePrivateInBackup && privateUnlockedNow;
    const includedTrash = includeTrashInBackup
      ? trashNotes.filter((n) => !n.isPrivate || canIncludePrivate)
      : [];
    const backupNotes: Note[] = [
      ...rawNotes,
      ...archivedNotes,
      ...(canIncludePrivate ? privateNotes : []),
      ...includedTrash,
    ];

    if (backupNotes.length === 0 && allNotebooks.length === 0) {
      emitToast('No notes or folders to back up yet.');
      return;
    }

    setIsCreatingBackup(true);
    try {
      const datePart = new Date().toISOString().slice(0, 10);
      const res = await executeExport({
        notes: backupNotes,
        notebooks: allNotebooks,
        tags: allTags,
        privateSafePasscode: canIncludePrivate
          ? settings.privateSafePasscode || undefined
          : undefined,
        forceBundle: true,
        format: 'JSON',
        filename: `InkPad_Full_Backup_${datePart}`,
        includeHeader: true,
        includeMetadata: true,
      });
      if (res.location) {
        emitToast(`Backup saved to ${res.location}`);
      } else {
        emitToast(`Backup downloaded (${res.filename})`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      emitToast(msg ? `Backup failed: ${msg}` : 'Failed to create backup');
    } finally {
      setIsCreatingBackup(false);
    }
  };

  const handleFullJsonBackup = async () => {
    const hasLockedPrivateNotes =
      privateNotes.length > 0 || trashNotes.some((n) => n.isPrivate);
    if (
      includePrivateInBackup &&
      hasLockedPrivateNotes &&
      !isPrivateSafeUnlocked &&
      settings.privateSafePasscode
    ) {
      setShowBackupAuthDialog(true);
      return;
    }
    await runFullJsonBackup(
      isPrivateSafeUnlocked || !settings.privateSafePasscode
    );
  };

  const handleScanPreview = () => {
    const sampleMd = buildMigrationSampleMarkdown(wizardSource, wizardCount);
    const parsed = parseContentToNotes(sampleMd, `Sample_${wizardSource}.md`, wizardNotebook);
    setWizardPreview(parsed);
  };

  const handleConfirmWizardImport = () => {
    importLocalNotes(
      wizardSource,
      wizardNotebook.trim() || 'Migrated Notes',
      wizardCount
    );
    setShowWizard(false);
    setWizardPreview(null);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex items-center gap-3 border-b border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] px-4 sm:px-6 py-4">
        <button
          type="button"
          onClick={onOpenDrawer}
          className="lg:hidden rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10"
          aria-label="Open menu"
        >
          <Menu className="h-5 w-5" />
        </button>
        <div className="flex items-center gap-2">
          <Download className="h-5 w-5 text-[#7C4DFF]" />
          <h1 className="font-display text-xl font-bold">Import & Export</h1>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-4xl space-y-5">
          {/* Offline Local File Import Card */}
          <section className="rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDE7F6] dark:bg-[#282046] text-[#7C4DFF]">
                  <FileUp className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">
                    Offline File Import
                  </h2>
                  <p className="mt-1 text-sm text-[#4A4458] dark:text-[#C8C0DD]">
                    Import notes directly in your browser from Markdown (.md), Plain Text (.txt), HTML (.html), Evernote (.enex), or JSON files.
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-1.5">
                  Target Notebook Name
                </label>
                <div className="relative">
                  <FolderInput className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#4A4458] dark:text-[#C8C0DD]" />
                  <input
                    type="text"
                    value={targetNotebookName}
                    onChange={(e) => setTargetNotebookName(e.target.value)}
                    placeholder="Imported Notes"
                    className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] pl-9 pr-3 py-2 text-sm focus:border-[#7C4DFF] focus:outline-none"
                  />
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".md,.markdown,.txt,.json,.html,.htm,.enex"
                  onChange={handleMultiFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={isImportingFiles}
                  onClick={() => fileInputRef.current?.click()}
                  style={{ backgroundColor: accent }}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-50"
                >
                  <FileUp className="h-4 w-4" />
                  <span>{isImportingFiles ? 'Importing...' : 'Select Files'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setWizardPreview(null);
                    setShowWizard(true);
                  }}
                  className="flex items-center gap-2 rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] px-4 py-2.5 text-sm font-semibold text-[#1C1833] dark:text-[#F0EBF9] hover:bg-[#F3EEF9] dark:hover:bg-[#1E1835]"
                >
                  <Wand2 className="h-4 w-4 text-[#7C4DFF]" />
                  <span>Import Wizard</span>
                </button>
              </div>
            </div>
          </section>

          {/* Export Notes & Archives Card */}
          <section className="rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDE7F6] dark:bg-[#282046] text-[#7C4DFF]">
                  <Upload className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">
                    Export Notes & Archives
                  </h2>
                  <p className="mt-1 text-sm text-[#4A4458] dark:text-[#C8C0DD]">
                    Export single or multiple notes as PDF, Markdown, HTML, TXT, JSON, or bundled ZIP archives ({exportableNotes.length} note{exportableNotes.length === 1 ? '' : 's'}).
                  </p>
                  {privateNotes.length > 0 && !isPrivateSafeUnlocked && (
                    <button
                      type="button"
                      onClick={() => setShowCenterAuthDialog(true)}
                      className="mt-1.5 inline-flex items-center gap-1 text-xs font-semibold text-[#7C4DFF] hover:underline"
                    >
                      <Lock className="h-3 w-3" />
                      <span>
                        Unlock PrivateSafe to include {privateNotes.length} private note
                        {privateNotes.length === 1 ? '' : 's'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowExportModal(true)}
                className="flex items-center justify-center gap-2 rounded-xl border border-[#7C4DFF] bg-[#EDE7F6] dark:bg-[#282046] px-4 py-2.5 text-sm font-semibold text-[#311B92] dark:text-[#EDE7F6] hover:opacity-90 shrink-0"
              >
                <Download className="h-4 w-4" />
                <span>Open Export Center</span>
              </button>
            </div>
          </section>

          {/* Full JSON Backup & Restore */}
          <section className="rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EDE7F6] dark:bg-[#282046] text-[#7C4DFF]">
                  <HardDriveUpload className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold">
                    Full JSON Backup & Restore
                  </h2>
                  <p className="mt-1 text-sm text-[#4A4458] dark:text-[#C8C0DD]">
                    Create a full `.json` backup or restore an exported backup while preserving folders, categories, tags, private notes, and trash items.
                  </p>

                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#4A4458] dark:text-[#C8C0DD]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includePrivateInBackup}
                        onChange={(e) => setIncludePrivateInBackup(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#7C4DFF]"
                      />
                      <span>
                        Include PrivateSafe ({privateNotes.length})
                      </span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeTrashInBackup}
                        onChange={(e) => setIncludeTrashInBackup(e.target.checked)}
                        className="h-3.5 w-3.5 rounded accent-[#7C4DFF]"
                      />
                      <span>Include Trash ({trashNotes.length})</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isCreatingBackup}
                  onClick={handleFullJsonBackup}
                  style={{ backgroundColor: accent }}
                  className="flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white hover:opacity-95 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  <span>{isCreatingBackup ? 'Backing up...' : 'Download Full Backup'}</span>
                </button>
                <input
                  ref={backupInputRef}
                  type="file"
                  accept=".json"
                  onChange={handleRestoreBackup}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => backupInputRef.current?.click()}
                  className="flex items-center justify-center gap-2 rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] px-4 py-2.5 text-sm font-semibold text-[#1C1833] dark:text-[#F0EBF9] hover:bg-[#F3EEF9] dark:hover:bg-[#1E1835]"
                >
                  <HardDriveUpload className="h-4 w-4 text-[#7C4DFF]" />
                  <span>Restore Backup JSON</span>
                </button>
              </div>
            </div>
          </section>

          {/* Offline Processing Notice */}
          <div className="flex items-start gap-3 rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#EDE7F6]/60 dark:bg-[#231D3A]/60 p-4 text-sm text-[#4A4458] dark:text-[#C8C0DD]">
            <ShieldCheck className="h-5 w-5 text-[#7C4DFF] shrink-0 mt-0.5" />
            <span>
              All imports and exports are processed 100% locally in your browser. Zero files or note contents leave your device.
            </span>
          </div>
        </div>
      </main>

      {showExportModal && (
        <ExportModal
          note={null}
          allNotes={exportableNotes}
          onDismiss={() => setShowExportModal(false)}
        />
      )}

      {showWizard && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowWizard(false)}
        >
          <div
            className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6 shadow-xl text-[#1C1833] dark:text-[#F0EBF9]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <Wand2 className="h-5 w-5 text-[#7C4DFF]" />
                <h3 className="font-display text-lg font-bold">Migration Import Wizard</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowWizard(false)}
                className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-1.5">
                  Source App / Format
                </label>
                <select
                  value={wizardSource}
                  onChange={(e) => {
                    setWizardSource(e.target.value);
                    setWizardPreview(null);
                  }}
                  className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm focus:border-[#7C4DFF] focus:outline-none"
                >
                  {IMPORT_SOURCES.map((src) => (
                    <option key={src} value={src}>
                      {src}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-1.5">
                    Target Notebook
                  </label>
                  <input
                    type="text"
                    value={wizardNotebook}
                    onChange={(e) => setWizardNotebook(e.target.value)}
                    className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm focus:border-[#7C4DFF] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-1.5">
                    Sample Items to Migrate
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={15}
                    value={wizardCount}
                    onChange={(e) => {
                      const val = Math.min(15, Math.max(1, Number(e.target.value) || 1));
                      setWizardCount(val);
                      setWizardPreview(null);
                    }}
                    className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm tabular-nums focus:border-[#7C4DFF] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="button"
                onClick={handleScanPreview}
                className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] py-2 text-sm font-semibold text-[#673AB7] dark:text-[#D1C4E9] hover:bg-[#F3EEF9] dark:hover:bg-[#1E1835]"
              >
                Scan & Preview Migration Batch
              </button>

              {wizardPreview && (
                <div className="rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] p-3 space-y-2 max-h-48 overflow-y-auto">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Ready to import {wizardPreview.length} parsed notes:</span>
                  </div>
                  {wizardPreview.map((item, idx) => (
                    <div
                      key={idx}
                      className="rounded-lg bg-white dark:bg-[#18132B] px-3 py-2 text-xs border border-[#E0D7F4] dark:border-[#362F4A]"
                    >
                      <div className="font-semibold truncate">{item.title || 'Untitled'}</div>
                      <div className="text-[#4A4458] dark:text-[#C8C0DD] truncate">
                        {item.content}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowWizard(false)}
                className="rounded-xl px-4 py-2 text-sm font-medium text-[#4A4458] dark:text-[#C8C0DD] hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmWizardImport}
                style={{ backgroundColor: accent }}
                className="rounded-xl px-4 py-2 text-sm font-semibold text-white"
              >
                Confirm Import
              </button>
            </div>
          </div>
        </div>
      )}

      {showBackupAuthDialog && (
        <PrivateSafeAuthDialog
          isSetPasscodeMode={!settings.privateSafePasscode}
          onConfirm={(pin) => {
            if (!settings.privateSafePasscode) {
              setPrivateSafePasscode(pin);
              setShowBackupAuthDialog(false);
              void runFullJsonBackup(true);
              return true;
            }
            const ok = unlockPrivateSafe(pin);
            if (ok) {
              setShowBackupAuthDialog(false);
              void runFullJsonBackup(true);
            }
            return ok;
          }}
          onDismiss={() => setShowBackupAuthDialog(false)}
        />
      )}

      {showCenterAuthDialog && (
        <PrivateSafeAuthDialog
          isSetPasscodeMode={!settings.privateSafePasscode}
          onConfirm={(pin) => {
            if (!settings.privateSafePasscode) {
              setPrivateSafePasscode(pin);
              setShowCenterAuthDialog(false);
              return true;
            }
            const ok = unlockPrivateSafe(pin);
            if (ok) {
              setShowCenterAuthDialog(false);
            }
            return ok;
          }}
          onDismiss={() => setShowCenterAuthDialog(false)}
        />
      )}
    </div>
  );
}
