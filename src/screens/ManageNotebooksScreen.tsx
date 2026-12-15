import React, { useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Edit3,
  Folder,
  Info,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { useNotes } from '../context/NotesContext';
import { DeleteNotebookAction, Notebook } from '../types/models';
import { NOTEBOOK_COLORS } from '../constants/theme';

interface ManageNotebooksScreenProps {
  onBack: () => void;
}

export function ManageNotebooksScreen({ onBack }: ManageNotebooksScreenProps) {
  const {
    allNotebooks,
    rawNotes,
    createNotebook,
    renameNotebook,
    moveNotebookUp,
    moveNotebookDown,
    deleteNotebookWithAction,
  } = useNotes();

  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [editingNotebook, setEditingNotebook] = useState<Notebook | null>(null);
  const [deletingNotebook, setDeletingNotebook] = useState<Notebook | null>(null);

  // Create state
  const [createName, setCreateName] = useState('');
  const [createColor, setCreateColor] = useState<string>(NOTEBOOK_COLORS[0]);

  // Edit state
  const [editName, setEditName] = useState('');
  const [editColor, setEditColor] = useState<string>(NOTEBOOK_COLORS[0]);

  // Delete state
  const [deleteAction, setDeleteAction] = useState<DeleteNotebookAction>(
    'MOVE_TO_UNCATEGORIZED'
  );
  const [targetNotebookId, setTargetNotebookId] = useState<number | null>(null);

  const openEdit = (nb: Notebook) => {
    setEditingNotebook(nb);
    setEditName(nb.name);
    setEditColor(nb.colorHex);
  };

  const openDelete = (nb: Notebook) => {
    setDeletingNotebook(nb);
    setDeleteAction('MOVE_TO_UNCATEGORIZED');
    const others = allNotebooks.filter((item) => item.id !== nb.id);
    setTargetNotebookId(others[0]?.id ?? null);
  };

  return (
    <div className="flex h-full flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] px-4 sm:px-6 py-3.5 sm:py-4">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="rounded-xl p-2 hover:bg-black/5 dark:hover:bg-white/10 shrink-0"
            aria-label="Back"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <h1 className="font-display text-lg sm:text-xl font-bold truncate">Manage Notebooks & Folders</h1>
        </div>

        <button
          type="button"
          onClick={() => setShowCreateDialog(true)}
          className="flex items-center gap-1.5 rounded-xl bg-[#673AB7] hover:bg-[#5E35B1] px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>New Notebook</span>
        </button>
      </header>

      <main className="flex-1 overflow-y-auto p-4 sm:p-6">
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex items-center gap-3 rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-4 text-xs text-[#4A4458] dark:text-[#C8C0DD]">
            <Info className="h-4 w-4 text-[#7C4DFF] shrink-0" />
            <span>
              Reorder, rename, or delete notebooks. Deleting a notebook lets you safely relocate its notes.
            </span>
          </div>

          {allNotebooks.length === 0 ? (
            <div className="rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-12 text-center text-sm text-[#4A4458] dark:text-[#C8C0DD]">
              No notebooks found. Click New Notebook to add one.
            </div>
          ) : (
            <div className="space-y-3">
              {allNotebooks.map((nb, index) => {
                const count = rawNotes.filter((n) => n.notebookId === nb.id).length;
                return (
                  <div
                    key={nb.id}
                    className="flex items-center gap-3 rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-3.5"
                  >
                    <div className="flex flex-col items-center">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => moveNotebookUp(nb)}
                        className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
                        title="Move Up"
                      >
                        <ChevronUp className="h-4 w-4" />
                      </button>
                      <span className="text-[11px] font-bold tabular-nums text-[#4A4458] dark:text-[#C8C0DD]">
                        #{index + 1}
                      </span>
                      <button
                        type="button"
                        disabled={index === allNotebooks.length - 1}
                        onClick={() => moveNotebookDown(nb)}
                        className="rounded p-1 hover:bg-black/5 dark:hover:bg-white/10 disabled:opacity-30"
                        title="Move Down"
                      >
                        <ChevronDown className="h-4 w-4" />
                      </button>
                    </div>

                    <div
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
                      style={{ backgroundColor: `${nb.colorHex}26`, color: nb.colorHex }}
                    >
                      <Folder className="h-5 w-5" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="font-display text-base font-bold truncate">{nb.name}</div>
                      <div className="text-xs text-[#4A4458] dark:text-[#C8C0DD] tabular-nums">
                        {count} note(s)
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => openEdit(nb)}
                      className="rounded-xl p-2 text-[#673AB7] dark:text-[#D1C4E9] hover:bg-[#EDE7F6] dark:hover:bg-[#282046]"
                      title="Rename notebook"
                    >
                      <Edit3 className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openDelete(nb)}
                      className="rounded-xl p-2 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      title="Delete notebook"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </main>

      {/* Create Notebook Modal */}
      {showCreateDialog && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setShowCreateDialog(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!createName.trim()) return;
              createNotebook(createName.trim(), createColor);
              setCreateName('');
              setShowCreateDialog(false);
            }}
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
            <input
              type="text"
              autoFocus
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="Notebook Name"
              className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm mb-4 focus:border-[#7C4DFF] focus:outline-none"
            />
            <div className="text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-2">
              Theme Color
            </div>
            <div className="flex gap-2.5 mb-5">
              {NOTEBOOK_COLORS.slice(0, 5).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setCreateColor(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-8 w-8 rounded-full ${
                    createColor === hex ? 'ring-2 ring-offset-2 ring-[#7C4DFF]' : ''
                  }`}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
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

      {/* Edit Notebook Modal */}
      {editingNotebook && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
          onClick={() => setEditingNotebook(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editName.trim()) return;
              renameNotebook(editingNotebook, editName.trim(), editColor);
              setEditingNotebook(null);
            }}
            className="w-full max-w-sm rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-lg font-bold mb-4">Edit Notebook</h3>
            <input
              type="text"
              autoFocus
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              placeholder="Notebook Name"
              className="w-full rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm mb-4 focus:border-[#7C4DFF] focus:outline-none"
            />
            <div className="text-xs font-semibold text-[#4A4458] dark:text-[#C8C0DD] mb-2">
              Theme Color
            </div>
            <div className="flex gap-2.5 mb-5">
              {NOTEBOOK_COLORS.slice(0, 5).map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => setEditColor(hex)}
                  style={{ backgroundColor: hex }}
                  className={`h-8 w-8 rounded-full ${
                    editColor === hex ? 'ring-2 ring-offset-2 ring-[#7C4DFF]' : ''
                  }`}
                />
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditingNotebook(null)}
                className="rounded-xl px-4 py-2 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-xl bg-[#673AB7] hover:bg-[#5E35B1] px-4 py-2 text-sm font-semibold text-white"
              >
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete Notebook Modal */}
      {deletingNotebook && (() => {
        const noteCount = rawNotes.filter(
          (n) => n.notebookId === deletingNotebook.id
        ).length;
        const otherNotebooks = allNotebooks.filter(
          (nb) => nb.id !== deletingNotebook.id
        );

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
            onClick={() => setDeletingNotebook(null)}
          >
            <div
              className="w-full max-w-md rounded-2xl border border-[#E0D7F4] dark:border-[#362F4A] bg-white dark:bg-[#18132B] p-6 shadow-xl"
              onClick={(e) => e.stopPropagation()}
            >
              <h3 className="font-display text-lg font-bold mb-2">
                Delete &apos;{deletingNotebook.name}&apos;?
              </h3>

              {noteCount > 0 ? (
                <div className="space-y-3 text-sm">
                  <p className="font-medium text-[#4A4458] dark:text-[#C8C0DD]">
                    This notebook contains {noteCount} note(s). Where would you like to move them?
                  </p>

                  <label className="flex items-center gap-2.5 cursor-pointer">
                    <input
                      type="radio"
                      checked={deleteAction === 'MOVE_TO_UNCATEGORIZED'}
                      onChange={() => setDeleteAction('MOVE_TO_UNCATEGORIZED')}
                      className="accent-[#673AB7]"
                    />
                    <span>Move to &apos;Uncategorized&apos;</span>
                  </label>

                  {otherNotebooks.length > 0 && (
                    <div>
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="radio"
                          checked={deleteAction === 'MOVE_TO_OTHER_NOTEBOOK'}
                          onChange={() => setDeleteAction('MOVE_TO_OTHER_NOTEBOOK')}
                          className="accent-[#673AB7]"
                        />
                        <span>Move to another notebook:</span>
                      </label>
                      {deleteAction === 'MOVE_TO_OTHER_NOTEBOOK' && (
                        <select
                          value={targetNotebookId ?? ''}
                          onChange={(e) => setTargetNotebookId(Number(e.target.value))}
                          className="mt-2 ml-6 w-[calc(100%-1.5rem)] rounded-xl border border-[#E0D7F4] dark:border-[#362F4A] bg-[#F8F6FC] dark:bg-[#1E1835] px-3 py-2 text-sm"
                        >
                          {otherNotebooks.map((nb) => (
                            <option key={nb.id} value={nb.id}>
                              {nb.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}

                  <label className="flex items-center gap-2.5 cursor-pointer text-red-600 dark:text-red-400">
                    <input
                      type="radio"
                      checked={deleteAction === 'MOVE_TO_TRASH'}
                      onChange={() => setDeleteAction('MOVE_TO_TRASH')}
                      className="accent-red-600"
                    />
                    <span>Move all {noteCount} notes to Trash</span>
                  </label>
                </div>
              ) : (
                <p className="text-sm text-[#4A4458] dark:text-[#C8C0DD]">
                  Are you sure you want to delete this empty notebook?
                </p>
              )}

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDeletingNotebook(null)}
                  className="rounded-xl px-4 py-2 text-sm font-medium hover:bg-black/5 dark:hover:bg-white/10"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetNb = otherNotebooks.find((n) => n.id === targetNotebookId);
                    deleteNotebookWithAction(
                      deletingNotebook.id,
                      deleteAction,
                      deleteAction === 'MOVE_TO_OTHER_NOTEBOOK'
                        ? targetNb?.id ?? null
                        : null,
                      deleteAction === 'MOVE_TO_OTHER_NOTEBOOK'
                        ? targetNb?.name ?? 'Uncategorized'
                        : 'Uncategorized'
                    );
                    setDeletingNotebook(null);
                  }}
                  className="rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2 text-sm font-semibold text-white"
                >
                  Delete Notebook
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
