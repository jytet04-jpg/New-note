import { ChecklistItem, Note, Notebook, NoteType, Tag } from '../types/models';

export interface ParsedImportBundle {
  notes: Partial<Note>[];
  notebooks: Partial<Notebook>[];
  tags: Partial<Tag>[];
  privateSafePasscode?: string;
}

export function parseContentToImportBundle(
  content: string,
  fileName: string,
  targetNotebookName = 'Imported Notes'
): ParsedImportBundle {
  const extension = fileName.split('.').pop()?.toLowerCase() || '';

  if (extension === 'enex' || content.includes('<en-export')) {
    return {
      notes: parseEnexNotes(content, targetNotebookName),
      notebooks: [],
      tags: [],
    };
  }
  if (
    extension === 'json' ||
    content.trim().startsWith('{') ||
    content.trim().startsWith('[')
  ) {
    return parseJsonBundle(content, targetNotebookName);
  }
  if (extension === 'md' || extension === 'markdown') {
    return {
      notes: [parseMarkdownNote(content, fileName, targetNotebookName)],
      notebooks: [],
      tags: [],
    };
  }
  if (extension === 'html' || extension === 'htm') {
    return {
      notes: [parseHtmlNote(content, fileName, targetNotebookName)],
      notebooks: [],
      tags: [],
    };
  }
  return {
    notes: [parsePlainTextNote(content, fileName, targetNotebookName)],
    notebooks: [],
    tags: [],
  };
}

export function parseContentToNotes(
  content: string,
  fileName: string,
  targetNotebookName = 'Imported Notes'
): Partial<Note>[] {
  return parseContentToImportBundle(content, fileName, targetNotebookName).notes;
}

export function parseMarkdownNote(
  rawContent: string,
  fileName: string,
  targetNotebookName: string
): Partial<Note> {
  let cleanTitle: string | null = null;
  let notebookFromFrontmatter: string | null = null;
  let tagsCsv = 'Markdown, Imported';
  let bodyContent = rawContent;
  const checklistItems: ChecklistItem[] = [];

  if (rawContent.startsWith('---')) {
    const endIdx = rawContent.indexOf('---', 3);
    if (endIdx > 3) {
      const frontmatter = rawContent.slice(3, endIdx);
      bodyContent = rawContent.slice(endIdx + 3).trim();
      for (const line of frontmatter.split(/\r?\n/)) {
        const lower = line.toLowerCase();
        if (lower.startsWith('title:')) {
          cleanTitle = line
            .slice(line.indexOf(':') + 1)
            .trim()
            .replace(/^["']|["']$/g, '');
        } else if (lower.startsWith('notebook:')) {
          const nb = line
            .slice(line.indexOf(':') + 1)
            .trim()
            .replace(/^["']|["']$/g, '');
          if (nb) {
            notebookFromFrontmatter = nb;
          }
        } else if (lower.startsWith('tags:')) {
          const rawTags = line
            .slice(line.indexOf(':') + 1)
            .trim()
            .replace(/^\[|\]$/g, '');
          if (rawTags) {
            tagsCsv = rawTags;
          }
        }
      }
    }
  }

  const lines = bodyContent.split(/\r?\n/);

  if (!cleanTitle) {
    const firstH1 = lines.find((line) => line.trim().startsWith('# '));
    if (firstH1) {
      cleanTitle = firstH1.trim().replace(/^#+\s*/, '').trim();
    }
  }

  const fallbackTitle = fileName
    .replace(/\.[^/.]+$/, '')
    .replace(/[_-]/g, ' ')
    .trim();

  const finalTitle = cleanTitle && cleanTitle.length > 0 ? cleanTitle : fallbackTitle || 'Imported Markdown';

  let noteType: NoteType = 'TEXT';
  for (const line of lines) {
    const trimmed = line.trim();
    if (
      trimmed.startsWith('- [ ]') ||
      trimmed.startsWith('- [x]') ||
      trimmed.startsWith('- [X]')
    ) {
      const isChecked = trimmed.toLowerCase().includes('[x]');
      const itemText = trimmed.slice(5).trim();
      if (itemText) {
        checklistItems.push({
          id: crypto.randomUUID(),
          text: itemText,
          isChecked,
          indentLevel: 0,
        });
      }
    }
  }

  let checklistJson = '[]';
  if (checklistItems.length > 0) {
    noteType = 'CHECKLIST';
    checklistJson = JSON.stringify(checklistItems);
  }

  const now = Date.now();
  return {
    title: finalTitle,
    content: bodyContent,
    type: noteType,
    notebookName: notebookFromFrontmatter || targetNotebookName,
    tagsCsv,
    checklistJson,
    createdTimestamp: now,
    updatedTimestamp: now,
  };
}

export function parsePlainTextNote(
  rawContent: string,
  fileName: string,
  targetNotebookName: string
): Partial<Note> {
  const nonBlankLines = rawContent.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const extractedTitle =
    nonBlankLines[0]?.trim().slice(0, 60) ||
    fileName.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim() ||
    'Imported Text Note';

  const now = Date.now();
  return {
    title: extractedTitle,
    content: rawContent,
    type: 'TEXT',
    notebookName: targetNotebookName,
    tagsCsv: 'TXT, Imported',
    createdTimestamp: now,
    updatedTimestamp: now,
  };
}

export function parseHtmlNote(
  rawContent: string,
  fileName: string,
  targetNotebookName: string
): Partial<Note> {
  const titleMatch = rawContent.match(/<title>(.*?)<\/title>/is);
  const extractedTitle =
    titleMatch?.[1]?.trim() ||
    fileName.replace(/\.[^/.]+$/, '').replace(/_/g, ' ').trim() ||
    'Imported HTML Note';

  const plainBody = rawContent
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]*>/g, '')
    .trim();

  const now = Date.now();
  return {
    title: extractedTitle,
    content: plainBody,
    type: 'TEXT',
    notebookName: targetNotebookName,
    tagsCsv: 'HTML, Imported',
    createdTimestamp: now,
    updatedTimestamp: now,
  };
}

export function parseEnexNotes(
  enexXml: string,
  targetNotebookName: string
): Partial<Note>[] {
  const notesList: Partial<Note>[] = [];
  const noteRegex = /<note>([\s\S]*?)<\/note>/gi;
  let match: RegExpExecArray | null;

  while ((match = noteRegex.exec(enexXml)) !== null) {
    const noteXml = match[1];
    const titleMatch = noteXml.match(/<title>([\s\S]*?)<\/title>/i);
    const title = titleMatch?.[1]?.trim() || 'Imported ENEX Note';

    const tags: string[] = [];
    const tagRegex = /<tag>([\s\S]*?)<\/tag>/gi;
    let tagMatch: RegExpExecArray | null;
    while ((tagMatch = tagRegex.exec(noteXml)) !== null) {
      const t = tagMatch[1].trim();
      if (t) tags.push(t);
    }
    const tagsCsv = tags.length > 0 ? `Evernote, ${tags.join(', ')}` : 'Evernote, Imported';

    const contentMatch = noteXml.match(/<content>([\s\S]*?)<\/content>/i);
    const rawContent = contentMatch?.[1] || '';
    const cleanContent = rawContent
      .replace(/<!\[CDATA\[/g, '')
      .replace(/\]\]>/g, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]*>/g, '')
      .trim();

    const now = Date.now();
    notesList.push({
      title,
      content: cleanContent,
      type: 'TEXT',
      notebookName: targetNotebookName,
      tagsCsv,
      createdTimestamp: now,
      updatedTimestamp: now,
    });
  }

  return notesList.length > 0
    ? notesList
    : [parsePlainTextNote(enexXml, 'Evernote_Note.txt', targetNotebookName)];
}

export function parseJsonBundle(
  jsonString: string,
  targetNotebookName: string
): ParsedImportBundle {
  try {
    const parsed = JSON.parse(jsonString.trim());
    if (Array.isArray(parsed)) {
      const notes = parsed
        .filter((item) => item && typeof item === 'object')
        .map((item) =>
          parseSingleJsonNote(item as Record<string, unknown>, targetNotebookName)
        );
      return { notes, notebooks: [], tags: [] };
    }
    if (parsed && typeof parsed === 'object') {
      const record = parsed as Record<string, unknown>;

      const notebooks: Partial<Notebook>[] = [];
      const notebookNameById = new Map<number, string>();
      if (Array.isArray(record.notebooks)) {
        record.notebooks.forEach((rawNb) => {
          if (!rawNb || typeof rawNb !== 'object') return;
          const nb = rawNb as Record<string, unknown>;
          const name = typeof nb.name === 'string' ? nb.name.trim() : '';
          if (!name) return;
          const id = typeof nb.id === 'number' ? nb.id : undefined;
          if (id !== undefined) {
            notebookNameById.set(id, name);
          }
          notebooks.push({
            id,
            name,
            colorHex: typeof nb.colorHex === 'string' ? nb.colorHex : '#7C4DFF',
            iconName: typeof nb.iconName === 'string' ? nb.iconName : 'folder',
            coverStyle:
              typeof nb.coverStyle === 'string' ? nb.coverStyle : 'abstract_gradient',
            orderIndex: typeof nb.orderIndex === 'number' ? nb.orderIndex : notebooks.length,
            createdTimestamp:
              typeof nb.createdTimestamp === 'number' ? nb.createdTimestamp : Date.now(),
          });
        });
      }

      const tags: Partial<Tag>[] = [];
      if (Array.isArray(record.tags)) {
        record.tags.forEach((rawTag) => {
          if (!rawTag || typeof rawTag !== 'object') return;
          const t = rawTag as Record<string, unknown>;
          const name = typeof t.name === 'string' ? t.name.trim() : '';
          if (!name) return;
          tags.push({
            name,
            colorHex: typeof t.colorHex === 'string' ? t.colorHex : '#FFB74D',
          });
        });
      }

      const privateSafePasscode =
        typeof record.privateSafePasscode === 'string' &&
        record.privateSafePasscode.trim().length > 0
          ? record.privateSafePasscode.trim()
          : undefined;

      if (Array.isArray(record.notes)) {
        const notes = record.notes
          .filter((item) => item && typeof item === 'object')
          .map((item) =>
            parseSingleJsonNote(
              item as Record<string, unknown>,
              targetNotebookName,
              notebookNameById
            )
          );
        return { notes, notebooks, tags, privateSafePasscode };
      }

      return {
        notes: [parseSingleJsonNote(record, targetNotebookName, notebookNameById)],
        notebooks,
        tags,
        privateSafePasscode,
      };
    }
    return { notes: [], notebooks: [], tags: [] };
  } catch {
    return {
      notes: [parsePlainTextNote(jsonString, 'Imported_JSON.txt', targetNotebookName)],
      notebooks: [],
      tags: [],
    };
  }
}

export function parseJsonNotes(
  jsonString: string,
  targetNotebookName: string
): Partial<Note>[] {
  return parseJsonBundle(jsonString, targetNotebookName).notes;
}

function parseSingleJsonNote(
  obj: Record<string, unknown>,
  targetNotebookName: string,
  notebookNameById?: Map<number, string>
): Partial<Note> {
  const title =
    (typeof obj.title === 'string' && obj.title.trim()) ||
    (typeof obj.titleText === 'string' && obj.titleText.trim()) ||
    'Imported JSON Note';
  const content =
    (typeof obj.content === 'string' && obj.content) ||
    (typeof obj.textContent === 'string' && obj.textContent) ||
    '';

  const validTypes: NoteType[] = [
    'TEXT',
    'CHECKLIST',
    'PHOTO',
    'AUDIO',
    'SKETCH',
    'FILE',
    'SMART_CARD',
    'LINK_BOOKMARK',
    'CODE',
    'TABLE',
    'DOCUMENT_SCAN',
  ];
  const rawType = typeof obj.type === 'string' ? obj.type : 'TEXT';
  const noteType: NoteType = validTypes.includes(rawType as NoteType)
    ? (rawType as NoteType)
    : 'TEXT';

  const rawNotebookId = typeof obj.notebookId === 'number' ? obj.notebookId : null;
  const rawNotebookName =
    typeof obj.notebookName === 'string' && obj.notebookName.trim()
      ? obj.notebookName.trim()
      : null;
  const resolvedNotebookName =
    rawNotebookName ||
    (rawNotebookId !== null ? notebookNameById?.get(rawNotebookId) : undefined) ||
    targetNotebookName;

  const linkedNoteIds = Array.isArray(obj.linkedNoteIds)
    ? obj.linkedNoteIds.filter((id): id is number => typeof id === 'number')
    : undefined;

  const now = Date.now();
  return {
    id: typeof obj.id === 'number' ? obj.id : undefined,
    title,
    content,
    type: noteType,
    notebookId: rawNotebookId,
    notebookName: resolvedNotebookName,
    tagsCsv: typeof obj.tagsCsv === 'string' ? obj.tagsCsv : 'JSON, Imported',
    colorHex: typeof obj.colorHex === 'string' ? obj.colorHex : '#FFFFFF',
    checklistJson: typeof obj.checklistJson === 'string' ? obj.checklistJson : '[]',
    attachmentsJson: typeof obj.attachmentsJson === 'string' ? obj.attachmentsJson : '[]',
    sketchPath: typeof obj.sketchPath === 'string' ? obj.sketchPath : null,
    smartCardMetaJson: typeof obj.smartCardMetaJson === 'string' ? obj.smartCardMetaJson : null,
    tableDataJson: typeof obj.tableDataJson === 'string' ? obj.tableDataJson : null,
    codeBlocksJson: typeof obj.codeBlocksJson === 'string' ? obj.codeBlocksJson : null,
    blocksJson: typeof obj.blocksJson === 'string' ? obj.blocksJson : null,
    fontName: typeof obj.fontName === 'string' ? obj.fontName : null,
    fontSizeSp: typeof obj.fontSizeSp === 'number' ? obj.fontSizeSp : null,
    isPinned: Boolean(obj.isPinned),
    isFavorite: Boolean(obj.isFavorite),
    isArchived: Boolean(obj.isArchived),
    isPrivate: Boolean(obj.isPrivate),
    isInTrash: Boolean(obj.isInTrash),
    trashedTimestamp:
      typeof obj.trashedTimestamp === 'number' ? obj.trashedTimestamp : 0,
    linkedNoteIds,
    createdTimestamp:
      typeof obj.createdTimestamp === 'number' ? obj.createdTimestamp : now,
    updatedTimestamp:
      typeof obj.updatedTimestamp === 'number' ? obj.updatedTimestamp : now,
  };
}

export function buildMigrationSampleMarkdown(
  sourceType: string,
  count: number
): string {
  const lines = [
    '# Imported Notes Summary',
    `Source: ${sourceType}`,
    `Date: ${new Date().toLocaleString()}`,
    '',
  ];
  for (let i = 1; i <= count; i++) {
    lines.push(`## Section Note ${i}`);
    lines.push(`- [ ] Task 1 for note ${i}`);
    lines.push(`- [x] Completed item for note ${i}`);
    lines.push(`Sample imported note content for entry ${i} from ${sourceType}.`);
    lines.push('');
  }
  return lines.join('\n');
}
