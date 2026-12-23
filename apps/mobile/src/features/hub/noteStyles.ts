import { NoteFontStyle, NoteThemeColor } from '../../services/apiClient';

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
    id: 'love',
    labelEn: 'Love',
    labelFa: 'عاشقانه',
    hintEn: 'Romantic serif italic',
    hintFa: 'خط احساسی و لطیف',
    fontFamily: 'serif',
    fontStyle: 'italic',
    letterSpacing: 0.4,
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
    fontStyle: 'normal',
    letterSpacing: 0,
  },
  {
    id: 'mono',
    labelEn: 'Note',
    labelFa: 'تایپی',
    hintEn: 'Cozy typewriter mono',
    hintFa: 'سبک ماشین تحریر',
    fontFamily: 'monospace',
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

export function getNoteFont(id?: string): NoteFontPreset {
  return NOTE_FONTS.find((f) => f.id === id) ?? NOTE_FONTS[2];
}

export function getNoteColor(id?: string): NoteColorPreset {
  return NOTE_COLORS.find((c) => c.id === id) ?? NOTE_COLORS[0];
}
