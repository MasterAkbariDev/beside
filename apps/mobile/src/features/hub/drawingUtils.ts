export interface DrawingStroke {
  color: string;
  width: number;
  d: string;
}

export const DRAWING_COLORS = [
  '#F08A9D', // Rose
  '#F6F2F4', // Pearl
  '#F0C987', // Champagne
  '#72D6B0', // Mint
  '#8DBAE8', // Sky
  '#B89BFF', // Lavender
] as const;

export const BRUSH_SIZES = [2.5, 4.5, 7.5] as const;

export const MAX_STROKES = 120;
export const CANVAS_VIEWBOX_W = 320;
export const CANVAS_VIEWBOX_H = 180;

export function parseDrawingJson(raw?: string | null): DrawingStroke[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const safe: DrawingStroke[] = [];
    for (const s of parsed) {
      if (
        s &&
        typeof s.color === 'string' &&
        /^#[0-9a-fA-F]{3,8}$/.test(s.color) &&
        typeof s.width === 'number' &&
        Number.isFinite(s.width) &&
        s.width > 0 &&
        s.width <= 24 &&
        typeof s.d === 'string' &&
        /^[MLQCTZmlqctz0-9.,\s-]+$/.test(s.d)
      ) {
        safe.push({ color: s.color, width: s.width, d: s.d });
      }
      if (safe.length >= MAX_STROKES) break;
    }
    return safe;
  } catch {
    return [];
  }
}

export function serializeDrawing(strokes: DrawingStroke[]): string {
  if (strokes.length === 0) return '';
  return JSON.stringify(strokes.slice(0, MAX_STROKES));
}
