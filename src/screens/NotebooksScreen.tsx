import React, { useState } from 'react';
import { Folder, Menu, Plus, Settings, Trash2, X } from 'lucide-react';
import { useNotes } from '../context/NotesContext';
import { NOTEBOOK_COLORS } from '../constants/theme';

interface NotebooksScreenProps {
  onNotebookClick: () => void;
  onOpenDrawer: () => void;
}

export function NotebooksScreen({
  onNotebookClick,
  onOpenDrawer,
}: NotebooksScreenProps) {
  const {
    allNotebooks,
    rawNotes,
    settings,
    selectSection,
    setNotebookFilter,
    createNotebook,
    deleteNotebook,
  } = useNotes();

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [newName, setNewName] = useState('');
  const [selectedColor, setSelectedColor] = useState<string>(NOTEBOOK_COLORS[0]);

  const accent = settings.accentColorHex || '#7C4DFF';

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    createNotebook(newName.trim(), selectedColor);
    setNewName('');
    setShowCreateDialog(false);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] px-4 sm:px-6 py-3.5 sm:py-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onOpenDrawer}
            className="lg:hidden rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <h1 className="font-display text-lg sm:text-xl font-bold truncate">Notebooks & Folders</h1>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => selectSection('MANAGE_NOTEBOOKS')}
            className="flex items-center gap-1.5 rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] px-3 py-2 text-xs font-semibold hover:bg-[#F3EEF9] dark:hover:bg-[#1E1835] whitespace-nowrap"
          >
            <Settings className="h-4 w-4" />
            <span>Manage</span>
          </button>
          <button
            type="button"
            onClick={() => setShowCreateDialog(true)}
            style={{ backgroundColor: accent }}
            className="flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-white whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>New Notebook</span>
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        {allNotebooks.length === 0 ? (
          <div className="flex h-full min-h-[320px] flex-col items-center justify-center text-center">
            <Folder className="h-12 w-12 text-[#7C4DFF]/40 mb-3" />
            <h2 className="font-display text-base font-bold">No Notebooks Created Yet</h2>
            <p className="mt-1 text-sm text-[#4A4458] dark:text-[#C8C0DD]">
              Group your notes into color-coded notebooks and folders.
            </p>
            <button
              type="button"
              onClick={() => setShowCreateDialog(true)}
              style={{ backgroundColor: accent }}
              className="mt-4 flex items-center gap-1.5 rounded-xl px-4 py-2 text-sm font-semibold text-white"
            >
              <Plus className="h-4 w-4" />
              <span>Create Notebook</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {allNotebooks.map((nb) => {
              const count = rawNotes.filter((n) => n.notebookId === nb.id).length;
              return (
                <div
                  key={nb.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setNotebookFilter(nb.id);
                    onNotebookClick();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setNotebookFilter(nb.id);
                      onNotebookClick();
                    }
                  }}
                  className="flex h-36 flex-col justify-between rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-5 hover:border-[#7C4DFF]/50 transition-colors cursor-pointer"
                >
                  <div className="flex items-center justify-between">
                    <div
                      className="flex h-10 w-10 items-center justify-center rounded-xl"
                      style={{ backgroundColor: `${nb.colorHex}26`, color: nb.colorHex }}
                    >
                      <Folder className="h-5 w-5" />
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        deleteNotebook(nb);
                      }}
                      className="rounded-lg p-1.5 text-[#4A4458] dark:text-[#C8C0DD] hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                      aria-label={`Delete ${nb.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div>
                    <h3 className="font-display text-base font-bold truncate">{nb.name}</h3>
                    <p className="text-xs text-[#4A4458] dark:text-[#C8C0DD] tabular-nums">
                      {count} {count === 1 ? 'note' : 'notes'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {showCreateDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowCreateDialog(false)}
        >
          <form
            onSubmit={handleCreate}
            className="w-full max-w-sm rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-display text-lg font-bold">Create Notebook</h3>
              <button
                type="button"
                onClick={() => setShowCreateDialog(false)}
                className="rounded-lg p-1 hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-1">
                  Notebook Name
                </label>
                <input
                  type="text"
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Work & Strategy"
                  className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm focus:border-[#7C4DFF] focus:outline-none"
                />
              </div>

              <div>
                <div className="text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-2">
                  Theme Color
                </div>
                <div className="flex flex-wrap gap-2.5">
                  {NOTEBOOK_COLORS.slice(0, 6).map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => setSelectedColor(hex)}
                      style={{ backgroundColor: hex }}
                      className={`h-8 w-8 rounded-full transition-transform ${
                        selectedColor === hex
                          ? 'ring-2 ring-offset-2 ring-[#7C4DFF] scale-110'
                          : ''
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowCreateDialog(false)}
                className="rounded-xl px-4 py-2 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#673AB7] hover:bg-[#5E35B1] px-4 py-2 text-sm font-semibold text-white"
              >
                Create
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
