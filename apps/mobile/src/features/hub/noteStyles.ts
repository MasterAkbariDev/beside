import { NoteFontStyle, NoteTextElement, NoteThemeColor } from '../../services/apiClient';

export interface NoteFontPreset {
  id: NoteFontStyle;
  labelEn: string;
  labelFa: string;
  hintEn: string;
  hintFa: string;
  fontFamily?: string;
  fontStyle: 'normal' | 'italic';
  letterSpacing: number;
}

export interface NoteColorPreset {
  id: NoteThemeColor;
  labelEn: string;
  labelFa: string;
  bg: string;
  border: string;
  text: string;
  accent: string;
}

export const NOTE_FONTS: readonly NoteFontPreset[] = [
  {
    id: 'script',
    labelEn: 'Script',
    labelFa: 'دست‌خط',
    hintEn: 'Flowing romantic script',
    hintFa: 'دست‌خط عاشقانه',
    fontFamily: 'DancingScript_700Bold',
    fontStyle: 'normal',
    letterSpacing: 0.2,
  },
  {
    id: 'love',
    labelEn: 'Love',
    labelFa: 'عاشقانه',
    hintEn: 'Romantic serif italic',
    hintFa: 'خط احساسی و لطیف',
    fontFamily: 'PlayfairDisplay_600SemiBold_Italic',
    fontStyle: 'italic',
    letterSpacing: 0.3,
  },
  {
    id: 'handwritten',
    labelEn: 'Journal',
    labelFa: 'یادداشت',
    hintEn: 'Casual marker handwriting',
    hintFa: 'نوشته صمیمی دستی',
    fontFamily: 'Caveat_600SemiBold',
    fontStyle: 'normal',
    letterSpacing: 0.2,
  },
  {
    id: 'editorial',
    labelEn: 'Editorial',
    labelFa: 'مجله‌ای',
    hintEn: 'Bold display serif',
    hintFa: 'تیتر کلاسیک شیک',
    fontFamily: 'PlayfairDisplay_600SemiBold',
    fontStyle: 'normal',
    letterSpacing: 0.15,
  },
  {
    id: 'playful',
    labelEn: 'Playful',
    labelFa: 'شاد',
    hintEn: 'Warm rounded lettering',
    hintFa: 'گرد و دوست‌داشتنی',
    fontFamily: 'Fredoka_600SemiBold',
    fontStyle: 'normal',
    letterSpacing: 0.1,
  },
  {
    id: 'serif',
    labelEn: 'Classic',
    labelFa: 'کلاسیک',
    hintEn: 'Warm editorial serif',
    hintFa: 'خط کتابی و رسمی',
    fontFamily: 'serif',
    fontStyle: 'normal',
    letterSpacing: 0.15,
  },
  {
    id: 'modern',
    labelEn: 'Modern',
    labelFa: 'مدرن',
    hintEn: 'Clean everyday sans',
    hintFa: 'خوانا و امروزی',
    fontFamily: 'Inter_600SemiBold',
    fontStyle: 'normal',
    letterSpacing: 0,
  },
  {
    id: 'mono',
    labelEn: 'Typewriter',
    labelFa: 'تایپی',
    hintEn: 'Cozy typewriter mono',
    hintFa: 'سبک ماشین تحریر',
    fontFamily: 'SpaceMono_400Regular',
    fontStyle: 'normal',
    letterSpacing: 0.2,
  },
];

export const NOTE_COLORS: readonly NoteColorPreset[] = [
  {
    id: 'rose',
    labelEn: 'Rose',
    labelFa: 'رز',
    bg: '#2D1B2A',
    border: '#F08A9D',
    text: '#FDECF0',
    accent: '#F08A9D',
  },
  {
    id: 'gold',
    labelEn: 'Champagne',
    labelFa: 'طلایی',
    bg: '#2C2419',
    border: '#F0C987',
    text: '#FFF4DC',
    accent: '#F0C987',
  },
  {
    id: 'mint',
    labelEn: 'Mint',
    labelFa: 'نعنایی',
    bg: '#182A26',
    border: '#72D6B0',
    text: '#E6FBF2',
    accent: '#72D6B0',
  },
  {
    id: 'ocean',
    labelEn: 'Ocean',
    labelFa: 'آبی',
    bg: '#182433',
    border: '#8DBAE8',
    text: '#E6F1FC',
    accent: '#8DBAE8',
  },
  {
    id: 'berry',
    labelEn: 'Velvet',
    labelFa: 'مخملی',
    bg: '#2A1B32',
    border: '#C98BE8',
    text: '#F6EBFC',
    accent: '#C98BE8',
  },
  {
    id: 'cream',
    labelEn: 'Cream',
    labelFa: 'کرمی',
    bg: '#FAF3E7',
    border: '#E0CBA8',
    text: '#2F241A',
    accent: '#B87846',
  },
];

export const NOTE_TEXT_COLORS = [
  '#FDECF0',
  '#F08A9D',
  '#F0C987',
  '#8DBAE8',
  '#72D6B0',
  '#C98BE8',
  '#FFFFFF',
  '#2F241A',
] as const;

export function getNoteFont(id?: string): NoteFontPreset {
  return NOTE_FONTS.find((f) => f.id === id) ?? NOTE_FONTS[6];
}

export function getNoteColor(id?: string): NoteColorPreset {
  return NOTE_COLORS.find((c) => c.id === id) ?? NOTE_COLORS[0];
}

/**
 * Returns a Persian-capable font when the text contains Arabic/Persian script
 * so Persian Love Notes render crisply instead of falling back to system glyphs.
 */
export function resolveFontFamilyForText(
  preset: NoteFontPreset,
  text: string,
): string | undefined {
  if (/[\u0600-\u06FF]/.test(text)) {
    return preset.id === 'script' || preset.id === 'love' || preset.id === 'editorial'
      ? 'Vazirmatn_700Bold'
      : 'Vazirmatn_500Medium';
  }
  return preset.fontFamily;
}

export function parseNoteElements(
  elementsJson?: string,
  fallbackText?: string,
  fallbackFont?: NoteFontStyle,
  fallbackColor?: string,
): NoteTextElement[] {
  if (elementsJson && elementsJson.trim()) {
    try {
      const parsed = JSON.parse(elementsJson);
      if (Array.isArray(parsed)) {
        const clean: NoteTextElement[] = parsed
          .filter((el) => el && typeof el.text === 'string' && el.text.trim().length > 0)
          .slice(0, 16)
          .map((el, idx) => ({
            id: typeof el.id === 'string' && el.id.trim() ? el.id : `txt-${idx + 1}`,
            text: String(el.text),
            x: Number.isFinite(el.x) ? Math.max(0.05, Math.min(0.95, el.x)) : 0.5,
            y: Number.isFinite(el.y) ? Math.max(0.05, Math.min(0.95, el.y)) : 0.5,
            fontStyle: (NOTE_FONTS.some((f) => f.id === el.fontStyle)
              ? el.fontStyle
              : 'modern') as NoteFontStyle,
            fontSize: Number.isFinite(el.fontSize) ? Math.max(12, Math.min(64, el.fontSize)) : 26,
            color:
              typeof el.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(el.color)
                ? el.color
                : fallbackColor || '#FDECF0',
            rotation: Number.isFinite(el.rotation) ? Math.max(-180, Math.min(180, el.rotation)) : 0,
            align:
              el.align === 'left' || el.align === 'right' || el.align === 'center'
                ? el.align
                : 'center',
          }));
        if (clean.length > 0) return clean;
      }
    } catch {
      // Fall through to legacy text fallback
    }
  }
  const legacy = (fallbackText ?? '').trim();
  if (!legacy) return [];
  return [
    {
      id: 'txt-legacy-1',
      text: legacy,
      x: 0.5,
      y: 0.72,
      fontStyle: fallbackFont && NOTE_FONTS.some((f) => f.id === fallbackFont) ? fallbackFont : 'script',
      fontSize: 24,
      color: fallbackColor || '#FDECF0',
      rotation: 0,
      align: 'center',
    },
  ];
}
