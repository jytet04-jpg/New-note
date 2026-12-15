import React, { useState } from 'react';
import { X } from 'lucide-react';
import { NotesProvider, useNotes } from './context/NotesContext';
import { Note, NoteType } from './types/models';
import { Sidebar } from './components/Sidebar';
import { NoteInfoSheet } from './components/NoteInfoSheet';
import { ExportModal } from './components/ExportModal';
import { AllNotesScreen } from './screens/AllNotesScreen';
import { NotebooksScreen } from './screens/NotebooksScreen';
import { ManageNotebooksScreen } from './screens/ManageNotebooksScreen';
import { TagsScreen } from './screens/TagsScreen';
import { PinnedNotesScreen } from './screens/PinnedNotesScreen';
import { RecentNotesScreen } from './screens/RecentNotesScreen';
import { ArchiveScreen } from './screens/ArchiveScreen';
import { PrivateSafeScreen } from './screens/PrivateSafeScreen';
import { TrashScreen } from './screens/TrashScreen';
import { ImportExportScreen } from './screens/ImportExportScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { NoteEditorScreen } from './screens/NoteEditorScreen';
import { NoteHistoryScreen } from './screens/NoteHistoryScreen';
import { MindMapScreen } from './screens/MindMapScreen';
import { LocalNetworkScreen } from './screens/LocalNetworkScreen';
import { LanAuthGate } from './components/LanAuthGate';

function AppShell() {
  const {
    currentSection,
    filterState,
    rawNotes,
    toastMessage,
    dismissToast,
    selectSection,
    lanModeReady,
    isLanClient,
    lanClientUnlocked,
  } = useNotes();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activeNoteIdForEdit, setActiveNoteIdForEdit] = useState<number | null>(null);
  const [activeNewNoteType, setActiveNewNoteType] = useState<NoteType>('TEXT');
  const [activeNewNoteNotebookId, setActiveNewNoteNotebookId] = useState<number | null>(null);
  const [activeNoteIdForHistory, setActiveNoteIdForHistory] = useState<number | null>(null);
  const [selectedNoteForInfo, setSelectedNoteForInfo] = useState<Note | null>(null);
  const [selectedNoteForExport, setSelectedNoteForExport] = useState<Note | null>(null);

  const openEditorForNote = (noteId: number) => {
    setActiveNoteIdForHistory(null);
    setActiveNewNoteNotebookId(null);
    setActiveNoteIdForEdit(noteId);
  };

  const openEditorForNewNote = (type: NoteType, notebookId: number | null = null) => {
    setActiveNoteIdForHistory(null);
    setActiveNewNoteType(type);
    setActiveNewNoteNotebookId(notebookId);
    setActiveNoteIdForEdit(0);
  };

  const openHistoryForNote = (noteId: number) => {
    setActiveNoteIdForHistory(noteId);
  };

  const renderMainContent = () => {
    if (activeNoteIdForHistory !== null) {
      return (
        <NoteHistoryScreen
          noteId={activeNoteIdForHistory}
          onBack={() => setActiveNoteIdForHistory(null)}
          onVersionRestored={(restored) => {
            setActiveNoteIdForHistory(null);
            setActiveNoteIdForEdit(restored.id);
          }}
        />
      );
    }

    if (activeNoteIdForEdit !== null) {
      return (
        <NoteEditorScreen
          noteId={activeNoteIdForEdit}
          initialType={activeNewNoteType}
          initialNotebookId={activeNewNoteNotebookId}
          onBack={() => setActiveNoteIdForEdit(null)}
          onOpenHistory={(savedNoteId) => {
            setActiveNoteIdForEdit(savedNoteId);
            setActiveNoteIdForHistory(savedNoteId);
          }}
          onOpenInfo={(note) => setSelectedNoteForInfo(note)}
          onExportNote={(note) => setSelectedNoteForExport(note)}
        />
      );
    }

    const commonProps = {
      onNoteClick: openEditorForNote,
      onOpenDrawer: () => setMobileDrawerOpen(true),
      onOpenInfo: (note: Note) => setSelectedNoteForInfo(note),
      onExportNote: (note: Note) => setSelectedNoteForExport(note),
      onViewHistory: openHistoryForNote,
    };

    switch (currentSection) {
      case 'ALL_NOTES':
        return (
          <AllNotesScreen
            {...commonProps}
            onCreateNote={(t) => openEditorForNewNote(t, filterState.selectedNotebookId)}
          />
        );
      case 'MIND_MAP':
        return (
          <MindMapScreen
            onNoteClick={openEditorForNote}
            onCreateNote={openEditorForNewNote}
            onOpenDrawer={() => setMobileDrawerOpen(true)}
          />
        );
      case 'NOTEBOOKS':
        return (
          <NotebooksScreen
            onOpenDrawer={() => setMobileDrawerOpen(true)}
            onNotebookClick={() => selectSection('ALL_NOTES')}
          />
        );
      case 'MANAGE_NOTEBOOKS':
        return (
          <ManageNotebooksScreen
            onBack={() => selectSection('NOTEBOOKS')}
          />
        );
      case 'TAGS':
        return (
          <TagsScreen
            onOpenDrawer={() => setMobileDrawerOpen(true)}
            onTagClick={() => selectSection('ALL_NOTES')}
          />
        );
      case 'PINNED':
        return <PinnedNotesScreen {...commonProps} />;
      case 'RECENT':
        return <RecentNotesScreen {...commonProps} />;
      case 'ARCHIVE':
        return <ArchiveScreen {...commonProps} />;
      case 'PRIVATE_SAFE':
        return <PrivateSafeScreen {...commonProps} />;
      case 'TRASH':
        return <TrashScreen onOpenDrawer={() => setMobileDrawerOpen(true)} />;
      case 'IMPORT_EXPORT':
        return <ImportExportScreen onOpenDrawer={() => setMobileDrawerOpen(true)} />;
      case 'SETTINGS':
        return <SettingsScreen onOpenDrawer={() => setMobileDrawerOpen(true)} />;
      case 'LAN_SHARE':
        return <LocalNetworkScreen onOpenDrawer={() => setMobileDrawerOpen(true)} />;
      default:
        return (
          <AllNotesScreen
            {...commonProps}
            onCreateNote={openEditorForNewNote}
          />
        );
    }
  };

  if (!lanModeReady) {
    return (
      <div className="flex h-screen h-dvh items-center justify-center bg-[#F8F6FC] dark:bg-[#0F0C1B] text-[#1C1833] dark:text-[#F0EBF9]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#7C4DFF] border-t-transparent" />
      </div>
    );
  }

  if (isLanClient && !lanClientUnlocked) {
    return <LanAuthGate />;
  }

  return (
    <div className="flex h-screen h-dvh overflow-hidden bg-[#F8F6FC] dark:bg-[#0F0C1B] text-[#1C1833] dark:text-[#F0EBF9]">
      <Sidebar
        mobileOpen={mobileDrawerOpen}
        onCloseMobile={() => setMobileDrawerOpen(false)}
        onNavigate={() => {
          setActiveNoteIdForEdit(null);
          setActiveNoteIdForHistory(null);
        }}
      />

      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        {renderMainContent()}
      </div>

      {selectedNoteForInfo && (
        <NoteInfoSheet
          note={selectedNoteForInfo}
          onDismiss={() => setSelectedNoteForInfo(null)}
        />
      )}

      {selectedNoteForExport && (
        <ExportModal
          note={selectedNoteForExport}
          allNotes={rawNotes}
          onDismiss={() => setSelectedNoteForExport(null)}
        />
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-xl border border-[#362F4A] bg-[#1C1833] dark:bg-[#282046] px-4 py-3 text-sm font-medium text-white shadow-lg"
        >
          <span>{toastMessage}</span>
          <button
            type="button"
            onClick={dismissToast}
            className="rounded p-0.5 hover:bg-white/10"
            aria-label="Dismiss notification"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <NotesProvider>
      <AppShell />
    </NotesProvider>
  );
}
