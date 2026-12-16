import { jsPDF } from 'jspdf';
import JSZip from 'jszip';
import { ChecklistItem, ExportFormat, Note, Notebook, Tag } from '../types/models';
import {
  bytesToBase64,
  EncryptedExportEnvelope,
  encryptWithPassphrase,
} from './cryptoService';
import { getCapacitorLanPlugin, isCapacitorNativePlatform } from './lanShareService';

export interface ExportOptions {
  notes: Note[];
  notebooks?: Notebook[];
  tags?: Tag[];
  privateSafePasscode?: string;
  forceBundle?: boolean;
  format: ExportFormat;
  filename: string;
  includeHeader: boolean;
  includeMetadata: boolean;
  preferShare?: boolean;
  encryptionPassword?: string;
}

export interface ExportResult {
  filename: string;
  location?: string;
  method: 'native' | 'share' | 'download';
}

const MIME_MAP: Record<ExportFormat, string> = {
  TXT: 'text/plain;charset=utf-8',
  PDF: 'application/pdf',
  JSON: 'application/json;charset=utf-8',
  MD: 'text/markdown;charset=utf-8',
  HTML: 'text/html;charset=utf-8',
  ZIP: 'application/zip',
};

const EXT_MAP: Record<ExportFormat, string> = {
  TXT: '.txt',
  PDF: '.pdf',
  JSON: '.json',
  MD: '.md',
  HTML: '.html',
  ZIP: '.zip',
};

function formatDate(ts: number): string {
  return new Date(ts || Date.now()).toLocaleString();
}

function safeIndent(level: unknown): number {
  const n = typeof level === 'number' && Number.isFinite(level) ? Math.floor(level) : 0;
  return Math.max(0, Math.min(8, n));
}

function parseChecklist(json: string | undefined | null): ChecklistItem[] {
  try {
    const parsed = JSON.parse(json || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function toPdfSafeText(input: string): string {
  // jsPDF's built-in Helvetica uses WinAnsi encoding; map unsupported Turkish/Unicode glyphs cleanly
  return (input || '')
    .replace(/ğ/g, 'g')
    .replace(/Ğ/g, 'G')
    .replace(/ş/g, 's')
    .replace(/Ş/g, 'S')
    .replace(/ı/g, 'i')
    .replace(/İ/g, 'I')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x09\x0A\x0D\x20-\xFF]/g, '?');
}

function buildPlainText(notes: Note[], includeHeader: boolean, includeMetadata: boolean): string {
  const lines: string[] = [];
  if (includeHeader) {
    lines.push('=========================================');
    lines.push('         LS NOTES EXPORT COLLECTION      ');
    lines.push(` Export Date: ${new Date().toLocaleString()}`);
    lines.push(` Total Notes: ${notes.length}`);
    lines.push('=========================================');
    lines.push('');
  }

  notes.forEach((note, index) => {
    lines.push(`--- NOTE #${index + 1} ---`);
    lines.push(`Title: ${note.title || 'Untitled Note'}`);
    if (includeMetadata) {
      lines.push(`Created: ${formatDate(note.createdTimestamp)}`);
      lines.push(`Modified: ${formatDate(note.updatedTimestamp)}`);
      if (note.notebookName) lines.push(`Notebook: ${note.notebookName}`);
      if (note.tagsCsv) lines.push(`Tags: ${note.tagsCsv}`);
    }
    lines.push('-----------------------------------------');
    const checklist = parseChecklist(note.checklistJson);
    if (checklist.length > 0) {
      checklist.forEach((item) => {
        lines.push(
          `${'  '.repeat(safeIndent(item.indentLevel))}[${item.isChecked ? 'x' : ' '}] ${item.text || ''}`
        );
      });
      lines.push('');
    }
    lines.push(note.content || '');
    lines.push('');
  });

  return lines.join('\n');
}

function buildMarkdownNote(note: Note, includeMetadata: boolean): string {
  const lines: string[] = [];
  if (includeMetadata) {
    lines.push('---');
    lines.push(`title: "${(note.title || 'Untitled Note').replace(/"/g, '\\"')}"`);
    lines.push(`notebook: "${(note.notebookName || 'Uncategorized').replace(/"/g, '\\"')}"`);
    if (note.tagsCsv) lines.push(`tags: [${note.tagsCsv}]`);
    lines.push(`created: "${new Date(note.createdTimestamp || Date.now()).toISOString()}"`);
    lines.push(`updated: "${new Date(note.updatedTimestamp || Date.now()).toISOString()}"`);
    lines.push('---');
    lines.push('');
  }
  lines.push(`# ${note.title || 'Untitled Note'}`);
  lines.push('');
  const checklist = parseChecklist(note.checklistJson);
  if (checklist.length > 0) {
    checklist.forEach((item) => {
      lines.push(
        `${'  '.repeat(safeIndent(item.indentLevel))}- [${item.isChecked ? 'x' : ' '}] ${item.text || ''}`
      );
    });
    lines.push('');
  }
  if (note.content) {
    lines.push(note.content);
  }
  return lines.join('\n');
}

function buildHtmlDocument(notes: Note[], includeHeader: boolean, includeMetadata: boolean): string {
  const escapeHtml = (str: string) =>
    (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const cards = notes
    .map((note) => {
      const checklist = parseChecklist(note.checklistJson);
      const checklistHtml =
        checklist.length > 0
          ? `<ul>${checklist
              .map(
                (item) =>
                  `<li style="list-style:none;">${item.isChecked ? '☑' : '☐'} ${escapeHtml(item.text || '')}</li>`
              )
              .join('')}</ul>`
          : '';
      const metaHtml = includeMetadata
        ? `<p style="color:#6b6280;font-size:12px;">Notebook: ${escapeHtml(
            note.notebookName || 'Uncategorized'
          )} · Modified: ${escapeHtml(formatDate(note.updatedTimestamp))}${
            note.tagsCsv ? ` · Tags: ${escapeHtml(note.tagsCsv)}` : ''
          }</p>`
        : '';
      return `<article style="background:#ffffff;border:1px solid #e0d7f4;border-radius:12px;padding:20px;margin-bottom:16px;">
        <h2 style="margin:0 0 8px 0;color:#1c1833;">${escapeHtml(note.title || 'Untitled Note')}</h2>
        ${metaHtml}
        ${checklistHtml}
        <pre style="white-space:pre-wrap;font-family:inherit;line-height:1.6;color:#2c2542;">${escapeHtml(
          note.content || ''
        )}</pre>
      </article>`;
    })
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>InkPad Export</title>
</head>
<body style="background:#f8f6fc;color:#1c1833;font-family:system-ui,-apple-system,sans-serif;max-width:860px;margin:40px auto;padding:0 20px;">
${
  includeHeader
    ? `<header style="margin-bottom:24px;border-bottom:1px solid #e0d7f4;padding-bottom:12px;">
         <h1 style="margin:0;color:#673ab7;">InkPad Collection</h1>
         <p style="margin:4px 0 0 0;color:#4a4458;font-size:14px;">Exported on ${escapeHtml(
           new Date().toLocaleString()
         )} · ${notes.length} note(s)</p>
       </header>`
    : ''
}
${cards}
</body>
</html>`;
}

function buildJsonPayload(
  notes: Note[],
  notebooks?: Notebook[],
  tags?: Tag[],
  forceBundle = false,
  privateSafePasscode?: string
): unknown {
  if (notes.length === 1 && !forceBundle) {
    return notes[0];
  }

  const usedNotebookIds = new Set(
    notes.map((n) => n.notebookId).filter((id): id is number => typeof id === 'number')
  );
  const usedNotebookNames = new Set(
    notes.map((n) => (n.notebookName || '').trim().toLowerCase()).filter(Boolean)
  );

  const includedNotebooks = (notebooks || []).filter(
    (nb) =>
      forceBundle ||
      usedNotebookIds.has(nb.id) ||
      usedNotebookNames.has(nb.name.trim().toLowerCase())
  );

  const usedTags = new Set<string>();
  notes.forEach((n) => {
    (n.tagsCsv || '').split(',').forEach((t) => {
      const clean = t.trim().toLowerCase();
      if (clean) usedTags.add(clean);
    });
  });

  const includedTags = (tags || []).filter(
    (t) => forceBundle || usedTags.has(t.name.trim().toLowerCase())
  );

  return {
    app: 'InkPad',
    version: 2,
    exportedAt: Date.now(),
    ...(privateSafePasscode ? { privateSafePasscode } : {}),
    notebooks: includedNotebooks,
    tags: includedTags,
    notes,
  };
}

function buildPdfBlob(notes: Note[], includeHeader: boolean, includeMetadata: boolean): Blob {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 40;
  const maxWidth = pageWidth - margin * 2;
  let y = margin + 10;

  const ensureSpace = (height: number) => {
    if (y + height > pageHeight - margin) {
      doc.addPage();
      y = margin + 10;
    }
  };

  if (includeHeader) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text('InkPad Collection', margin, y);
    y += 22;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(100);
    doc.text(
      toPdfSafeText(`Exported on ${new Date().toLocaleString()} | Total notes: ${notes.length}`),
      margin,
      y
    );
    y += 14;
    doc.setDrawColor(210);
    doc.line(margin, y, pageWidth - margin, y);
    y += 18;
    doc.setTextColor(20);
  }

  notes.forEach((note, idx) => {
    ensureSpace(50);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    const titleLines = doc.splitTextToSize(
      toPdfSafeText(`${idx + 1}. ${note.title || 'Untitled Note'}`),
      maxWidth
    );
    titleLines.forEach((line: string) => {
      ensureSpace(18);
      doc.text(line, margin, y);
      y += 16;
    });

    if (includeMetadata) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(110);
      const meta = [
        `Created: ${formatDate(note.createdTimestamp)}`,
        note.notebookName ? `Notebook: ${note.notebookName}` : '',
        note.tagsCsv ? `Tags: ${note.tagsCsv}` : '',
      ]
        .filter(Boolean)
        .join(' | ');
      const metaLines = doc.splitTextToSize(toPdfSafeText(meta), maxWidth);
      metaLines.forEach((line: string) => {
        ensureSpace(14);
        doc.text(line, margin, y);
        y += 13;
      });
      doc.setTextColor(20);
      y += 4;
    }

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    const checklist = parseChecklist(note.checklistJson);
    const bodyText = [
      ...checklist.map(
        (c) =>
          `${'  '.repeat(safeIndent(c.indentLevel))}[${c.isChecked ? 'x' : ' '}] ${c.text || ''}`
      ),
      note.content || '',
    ]
      .filter(Boolean)
      .join('\n');

    const wrapped = doc.splitTextToSize(toPdfSafeText(bodyText || '(No content)'), maxWidth);
    wrapped.forEach((line: string) => {
      ensureSpace(15);
      doc.text(line, margin, y);
      y += 15;
    });

    y += 14;
    ensureSpace(20);
    doc.setDrawColor(230);
    doc.line(margin, y, pageWidth - margin, y);
    y += 18;
  });

  return doc.output('blob');
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx === -1) {
        reject(new Error('Failed to encode file data'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read blob'));
    reader.readAsDataURL(blob);
  });
}

export function canWebShareFiles(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return isCapacitorNativePlatform();
  }
  return typeof File !== 'undefined' && typeof navigator.canShare === 'function';
}

function triggerBrowserBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener noreferrer';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  window.setTimeout(() => {
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
  }, 2000);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 60_000);
}

async function tryShareFile(blob: Blob, filename: string, mimeType: string): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  try {
    const file = new File([blob], filename, { type: mimeType });
    if (typeof navigator.canShare === 'function' && !navigator.canShare({ files: [file] })) {
      return false;
    }
    await navigator.share({
      files: [file],
      title: filename,
    });
    return true;
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      // User dismissed share sheet intentionally
      return true;
    }
    return false;
  }
}

export async function deliverExportBlob(
  blob: Blob,
  filename: string,
  mimeType: string,
  preferShare = false
): Promise<ExportResult> {
  const cap = getCapacitorLanPlugin();

  if (cap) {
    const base64Data = await blobToBase64(blob);
    if (preferShare && typeof cap.shareExportFile === 'function') {
      const res = await cap.shareExportFile({ filename, mimeType, base64Data });
      return {
        filename: res.filename || filename,
        location: res.location,
        method: 'share',
      };
    }
    if (typeof cap.saveExportFile === 'function') {
      const res = await cap.saveExportFile({ filename, mimeType, base64Data });
      return {
        filename: res.filename || filename,
        location: res.location,
        method: 'native',
      };
    }
    // Fallback if running on an older native APK build without saveExportFile
    if (await tryShareFile(blob, filename, mimeType)) {
      return { filename, method: 'share' };
    }
  }

  if (preferShare) {
    const shared = await tryShareFile(blob, filename, mimeType);
    if (shared) {
      return { filename, method: 'share' };
    }
  }

  const supportsDownloadAttr =
    typeof HTMLAnchorElement !== 'undefined' && 'download' in HTMLAnchorElement.prototype;

  if (!supportsDownloadAttr) {
    const shared = await tryShareFile(blob, filename, mimeType);
    if (shared) {
      return { filename, method: 'share' };
    }
  }

  triggerBrowserBlobDownload(blob, filename);
  return { filename, method: 'download' };
}

export async function executeExport(options: ExportOptions): Promise<ExportResult> {
  const {
    notes,
    notebooks,
    tags,
    privateSafePasscode,
    forceBundle = false,
    format,
    filename,
    includeHeader,
    includeMetadata,
    preferShare = false,
    encryptionPassword,
  } = options;

  const cleanBase = (filename || 'InkPad_Export').trim().replace(/[\\/:*?"<>|]+/g, '_') || 'InkPad_Export';
  const ext = EXT_MAP[format];
  const finalFilename = cleanBase.toLowerCase().endsWith(ext) ? cleanBase : `${cleanBase}${ext}`;
  const mimeType = MIME_MAP[format];

  let blob: Blob;
  let textPayload: string | null = null;

  if (format === 'JSON') {
    const payload = buildJsonPayload(notes, notebooks, tags, forceBundle, privateSafePasscode);
    textPayload = JSON.stringify(payload, null, 2);
    blob = new Blob([textPayload], { type: mimeType });
  } else if (format === 'TXT') {
    textPayload = buildPlainText(notes, includeHeader, includeMetadata);
    blob = new Blob([textPayload], { type: mimeType });
  } else if (format === 'MD') {
    textPayload = notes.map((n) => buildMarkdownNote(n, includeMetadata)).join('\n\n---\n\n');
    blob = new Blob([textPayload], { type: mimeType });
  } else if (format === 'HTML') {
    textPayload = buildHtmlDocument(notes, includeHeader, includeMetadata);
    blob = new Blob([textPayload], { type: mimeType });
  } else if (format === 'ZIP') {
    const zip = new JSZip();
    notes.forEach((note, idx) => {
      const safeName = (note.title || `note_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      const folderPrefix =
        note.notebookName && note.notebookName !== 'Uncategorized'
          ? `${note.notebookName.replace(/[^a-zA-Z0-9_-]/g, '_')}/`
          : '';
      zip.file(`${folderPrefix}${idx + 1}_${safeName}.md`, buildMarkdownNote(note, includeMetadata));
    });
    const backupPayload = buildJsonPayload(notes, notebooks, tags, true);
    zip.file('inkpad_backup.json', JSON.stringify(backupPayload, null, 2));
    blob = await zip.generateAsync({ type: 'blob' });
  } else {
    blob = buildPdfBlob(notes, includeHeader, includeMetadata);
  }

  const cleanPass = encryptionPassword?.trim();
  if (cleanPass) {
    const isText = textPayload !== null;
    const rawToEncrypt = isText
      ? textPayload!
      : bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
    const { envelope } = await encryptWithPassphrase(rawToEncrypt, cleanPass);
    const wrapped: EncryptedExportEnvelope = {
      ...envelope,
      app: 'InkPad',
      encryptedExport: true,
      originalFormat: format,
      originalFilename: finalFilename,
      originalMimeType: mimeType,
      encoding: isText ? 'utf8' : 'base64',
    };
    const encryptedFilename =
      format === 'JSON'
        ? finalFilename
        : `${cleanBase.replace(/\.[^/.]+$/, '')}.enc.json`;
    const encryptedBlob = new Blob([JSON.stringify(wrapped, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    return deliverExportBlob(
      encryptedBlob,
      encryptedFilename,
      'application/json;charset=utf-8',
      preferShare
    );
  }

  return deliverExportBlob(blob, finalFilename, mimeType, preferShare);
}
