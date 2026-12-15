import { NoteType } from '../types/models';

export const ACCENT_SWATCHES = [
  { hex: '#7C4DFF', name: 'Deep Violet' },
  { hex: '#3F51B5', name: 'Indigo Blue' },
  { hex: '#009688', name: 'Teal Craft' },
  { hex: '#E91E63', name: 'Rose Art' },
  { hex: '#FF9800', name: 'Amber Gold' },
  { hex: '#4CAF50', name: 'Emerald Forest' },
  { hex: '#607D8B', name: 'Slate Stone' },
] as const;

export const NOTE_COLORS_LIGHT = [
  { hex: '#FFFFFF', name: 'Default White' },
  { hex: '#EDE7F6', name: 'Lavender' },
  { hex: '#E3F2FD', name: 'Soft Blue' },
  { hex: '#E8F5E9', name: 'Soft Mint' },
  { hex: '#FFF3E0', name: 'Soft Peach' },
  { hex: '#FCE4EC', name: 'Soft Rose' },
  { hex: '#FFFDE7', name: 'Soft Lemon' },
  { hex: '#F3E5F5', name: 'Soft Violet' },
  { hex: '#E0F2F1', name: 'Teal Tint' },
  { hex: '#EFEBE9', name: 'Warm Sand' },
] as const;

export const NOTE_COLORS_DARK = [
  { hex: '#1E1E2E', name: 'Dark Base' },
  { hex: '#2A2050', name: 'Deep Purple' },
  { hex: '#1E2D4A', name: 'Deep Blue' },
  { hex: '#1E3A2B', name: 'Deep Forest' },
  { hex: '#422E1A', name: 'Deep Amber' },
  { hex: '#4A1E2B', name: 'Deep Wine' },
  { hex: '#3E3D1E', name: 'Deep Olive' },
  { hex: '#331E4A', name: 'Deep Violet' },
  { hex: '#1E3838', name: 'Deep Teal' },
  { hex: '#2D2A26', name: 'Warm Espresso' },
] as const;

export const NOTEBOOK_COLORS = [
  '#7C4DFF',
  '#FF5722',
  '#00B0FF',
  '#4CAF50',
  '#E91E63',
  '#FF9800',
  '#9C27B0',
  '#009688',
  '#3F51B5',
] as const;

export const TAG_COLORS = [
  '#FFB74D',
  '#E91E63',
  '#00C853',
  '#9C27B0',
  '#00B0FF',
  '#7C4DFF',
  '#009688',
] as const;

export const AVAILABLE_FONTS = [
  'Raleway',
  'Roboto',
  'Ruda',
  'Ubuntu',
  'Zilla Slab',
  'Sans-serif',
  'Serif',
  'Monospace',
] as const;

export function getCssFontFamily(fontName?: string | null): string {
  switch ((fontName || '').toLowerCase()) {
    case 'serif':
      return "'Source Serif 4', Georgia, serif";
    case 'monospace':
      return "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace";
    case 'raleway':
      return "'Raleway', 'Plus Jakarta Sans', sans-serif";
    case 'ruda':
      return "'Ruda', 'DM Sans', sans-serif";
    case 'ubuntu':
      return "'Ubuntu', 'DM Sans', sans-serif";
    case 'zilla slab':
      return "'Zilla Slab', 'Source Serif 4', serif";
    case 'roboto':
    case 'sans-serif':
    default:
      return "'DM Sans', system-ui, -apple-system, sans-serif";
  }
}

export function resolveNoteCardSurface(colorHex: string, isDark: boolean): string {
  const normalized = (colorHex || '#FFFFFF').toUpperCase();
  if (!isDark) return normalized;
  const lightIdx = NOTE_COLORS_LIGHT.findIndex((c) => c.hex === normalized);
  if (lightIdx >= 0) {
    return NOTE_COLORS_DARK[lightIdx].hex;
  }
  return '#1E1E2E';
}

export const NOTE_TYPE_LABELS: Record<NoteType, string> = {
  TEXT: 'Text Note',
  CHECKLIST: 'Checklist',
  PHOTO: 'Photo Note',
  AUDIO: 'Audio Note',
  SKETCH: 'Sketch',
  FILE: 'File Note',
  SMART_CARD: 'Smart Card',
  LINK_BOOKMARK: 'Bookmark',
  CODE: 'Code Snippet',
  TABLE: 'Table Note',
  DOCUMENT_SCAN: 'Document Scan',
};
