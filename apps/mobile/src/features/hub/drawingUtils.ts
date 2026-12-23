export interface DrawingStroke {
  color: string;
  width: number;
  d: string;
}

export type DrawingTool = 'pen' | 'marker' | 'eraser';

export const DRAWING_COLORS = [
  '#F08A9D', // Rose
  '#F6F2F4', // Pearl
  '#F0C987', // Champagne
  '#72D6B0', // Mint
  '#8DBAE8', // Sky
  '#B89BFF', // Lavender
  '#FF9B7A', // Coral
  '#2F241A', // Ink (great on Cream card)
] as const;

export const BRUSH_SIZES = [2.5, 4.5, 8, 13] as const;

export const MAX_STROKES = 120;
export const CANVAS_VIEWBOX_W = 320;
export const CANVAS_VIEWBOX_H = 180;

export interface StampPreset {
  id: 'heart' | 'star' | 'sparkle' | 'infinity' | 'smile';
  labelEn: string;
  labelFa: string;
  icon: string;
  /** Centered around (0,0) in a roughly 36x36 box using only M/L/Q/C/Z commands. */
  buildPath: (cx: number, cy: number, scale?: number) => string;
}

function r1(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

export const STAMP_PRESETS: readonly StampPreset[] = [
  {
    id: 'heart',
    labelEn: 'Heart',
    labelFa: 'قلب',
    icon: '♥',
    buildPath: (cx, cy, s = 1) =>
      `M${r1(cx)} ${r1(cy + 14 * s)}` +
      `C${r1(cx - 22 * s)} ${r1(cy - 2 * s)} ${r1(cx - 18 * s)} ${r1(cy - 20 * s)} ${r1(cx)} ${r1(cy - 8 * s)}` +
      `C${r1(cx + 18 * s)} ${r1(cy - 20 * s)} ${r1(cx + 22 * s)} ${r1(cy - 2 * s)} ${r1(cx)} ${r1(cy + 14 * s)}Z`,
  },
  {
    id: 'star',
    labelEn: 'Star',
    labelFa: 'ستاره',
    icon: '★',
    buildPath: (cx, cy, s = 1) => {
      const pts: string[] = [];
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const rad = (i % 2 === 0 ? 17 : 7.5) * s;
        const x = cx + Math.cos(angle) * rad;
        const y = cy + Math.sin(angle) * rad;
        pts.push(`${i === 0 ? 'M' : 'L'}${r1(x)} ${r1(y)}`);
      }
      return `${pts.join('')}Z`;
    },
  },
  {
    id: 'sparkle',
    labelEn: 'Sparkle',
    labelFa: 'درخشش',
    icon: '✦',
    buildPath: (cx, cy, s = 1) =>
      `M${r1(cx)} ${r1(cy - 18 * s)}` +
      `Q${r1(cx + 3 * s)} ${r1(cy - 3 * s)} ${r1(cx + 18 * s)} ${r1(cy)}` +
      `Q${r1(cx + 3 * s)} ${r1(cy + 3 * s)} ${r1(cx)} ${r1(cy + 18 * s)}` +
      `Q${r1(cx - 3 * s)} ${r1(cy + 3 * s)} ${r1(cx - 18 * s)} ${r1(cy)}` +
      `Q${r1(cx - 3 * s)} ${r1(cy - 3 * s)} ${r1(cx)} ${r1(cy - 18 * s)}Z`,
  },
  {
    id: 'infinity',
    labelEn: 'Forever',
    labelFa: 'تا ابد',
    icon: '∞',
    buildPath: (cx, cy, s = 1) =>
      `M${r1(cx)} ${r1(cy)}` +
      `C${r1(cx - 8 * s)} ${r1(cy - 14 * s)} ${r1(cx - 24 * s)} ${r1(cy - 14 * s)} ${r1(cx - 24 * s)} ${r1(cy)}` +
      `C${r1(cx - 24 * s)} ${r1(cy + 14 * s)} ${r1(cx - 8 * s)} ${r1(cy + 14 * s)} ${r1(cx)} ${r1(cy)}` +
      `C${r1(cx + 8 * s)} ${r1(cy - 14 * s)} ${r1(cx + 24 * s)} ${r1(cy - 14 * s)} ${r1(cx + 24 * s)} ${r1(cy)}` +
      `C${r1(cx + 24 * s)} ${r1(cy + 14 * s)} ${r1(cx + 8 * s)} ${r1(cy + 14 * s)} ${r1(cx)} ${r1(cy)}`,
  },
  {
    id: 'smile',
    labelEn: 'Smile',
    labelFa: 'لبخند',
    icon: '☺',
    buildPath: (cx, cy, s = 1) =>
      `M${r1(cx - 12 * s)} ${r1(cy + 2 * s)}` +
      `Q${r1(cx)} ${r1(cy + 16 * s)} ${r1(cx + 12 * s)} ${r1(cy + 2 * s)}` +
      `M${r1(cx - 7 * s)} ${r1(cy - 7 * s)}L${r1(cx - 7 * s)} ${r1(cy - 4 * s)}` +
      `M${r1(cx + 7 * s)} ${r1(cy - 7 * s)}L${r1(cx + 7 * s)} ${r1(cy - 4 * s)}`,
  },
];

export function createStampStroke(
  stampId: StampPreset['id'],
  color: string,
  width: number,
  indexOffset = 0,
): DrawingStroke | null {
  const preset = STAMP_PRESETS.find((s) => s.id === stampId);
  if (!preset) return null;
  const cx = 80 + ((indexOffset * 53) % 160);
  const cy = 62 + ((indexOffset * 37) % 58);
  const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#F08A9D';
  const safeWidth = Math.max(2, Math.min(8, width));
  return {
    color: safeColor,
    width: safeWidth,
    d: preset.buildPath(cx, cy, 1.05),
  };
}

export function extractPathPoints(d: string): Array<{ x: number; y: number }> {
  const nums = d.match(/-?\d*\.?\d+/g);
  if (!nums || nums.length < 2) return [];
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = Number(nums[i]);
    const y = Number(nums[i + 1]);
    if (Number.isFinite(x) && Number.isFinite(y)) {
      pts.push({ x, y });
    }
  }
  return pts;
}

/**
 * Finds the topmost stroke whose coordinates pass near (x, y) in viewBox space.
 * Used by the real stroke eraser so deleting never paints background color over card themes.
 */
export function findStrokeIndexAtPoint(
  strokes: DrawingStroke[],
  x: number,
  y: number,
  hitRadius = 14,
): number {
  for (let i = strokes.length - 1; i >= 0; i--) {
    const st = strokes[i];
    const r = Math.max(hitRadius, st.width * 1.4);
    const r2 = r * r;
    const pts = extractPathPoints(st.d);
    for (const p of pts) {
      const dx = p.x - x;
      const dy = p.y - y;
      if (dx * dx + dy * dy <= r2) return i;
    }
  }
  return -1;
}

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
        /^#[0-9a-fA-F]{6}$/.test(s.color) &&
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
