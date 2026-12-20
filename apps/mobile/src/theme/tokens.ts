export type ThemePreference = 'system' | 'dark' | 'light';
export type ResolvedThemeMode = 'dark' | 'light';

export interface MidnightAtlasColors {
  background: string;
  surface: string;
  elevatedSurface: string;
  primaryAccent: string;
  secondaryAccent: string;
  primaryText: string;
  secondaryText: string;
  border: string;

  // Semantic status tokens derived harmonically from Midnight Atlas
  success: string;
  warning: string;
  danger: string;
  info: string;
  muted: string;
  overlay: string;
  cardShadow: string;
  accentSubtle: string;
  secondaryAccentSubtle: string;
  warningSubtle: string;
  dangerSubtle: string;
  // Intimate partner warmth & champagne accents
  partnerWarmth: string;
  partnerWarmthSubtle: string;
  champagne: string;
  champagneSubtle: string;
}

export const DARK_THEME_COLORS: MidnightAtlasColors = {
  background: '#1B1826',
  surface: '#242032',
  elevatedSurface: '#2E2940',
  primaryAccent: '#F08A9D',
  secondaryAccent: '#8DBAE8',
  primaryText: '#F6F2F4',
  secondaryText: '#B2A8BE',
  border: '#3E3754',

  success: '#6CD4B0',
  warning: '#F0C987',
  danger: '#E87C88',
  info: '#8DBAE8',
  muted: '#7B728A',
  overlay: 'rgba(27, 24, 38, 0.76)',
  cardShadow: 'rgba(10, 8, 18, 0.45)',
  accentSubtle: 'rgba(240, 138, 157, 0.17)',
  secondaryAccentSubtle: 'rgba(141, 186, 232, 0.16)',
  warningSubtle: 'rgba(240, 201, 135, 0.16)',
  dangerSubtle: 'rgba(232, 124, 136, 0.17)',
  partnerWarmth: '#F5A3B3',
  partnerWarmthSubtle: 'rgba(245, 163, 179, 0.18)',
  champagne: '#F0C987',
  champagneSubtle: 'rgba(240, 201, 135, 0.16)',
};

export const LIGHT_THEME_COLORS: MidnightAtlasColors = {
  background: '#F6F2F4',
  surface: '#FCF9FA',
  elevatedSurface: '#EFE8EB',
  primaryAccent: '#C9556F',
  secondaryAccent: '#4C7397',
  primaryText: '#231B24',
  secondaryText: '#6D606B',
  border: '#E3D8DD',

  success: '#2D8A6B',
  warning: '#B87B24',
  danger: '#C44B5A',
  info: '#4C7397',
  muted: '#9A8D97',
  overlay: 'rgba(35, 27, 36, 0.42)',
  cardShadow: 'rgba(35, 27, 36, 0.06)',
  accentSubtle: 'rgba(201, 85, 111, 0.11)',
  secondaryAccentSubtle: 'rgba(76, 115, 151, 0.11)',
  warningSubtle: 'rgba(184, 123, 36, 0.11)',
  dangerSubtle: 'rgba(196, 75, 90, 0.11)',
  partnerWarmth: '#C9556F',
  partnerWarmthSubtle: 'rgba(201, 85, 111, 0.12)',
  champagne: '#A97835',
  champagneSubtle: 'rgba(169, 120, 53, 0.12)',
};

export const SPACING = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  sm: 10,
  card: 16, // 14-18px standard card radii
  cardLg: 18,
  sheet: 24, // 20-26px bottom-sheet radii
  pill: 999,
} as const;

export const ICON_SIZES = {
  xs: 14,
  sm: 18,
  md: 20,
  lg: 24,
  xl: 28,
} as const;

export const TYPOGRAPHY = {
  fontFamily: {
    regular: 'Inter_400Regular',
    medium: 'Inter_500Medium',
    semibold: 'Inter_600SemiBold',
    bold: 'Inter_700Bold',
    persianRegular: 'Vazirmatn_400Regular',
    persianMedium: 'Vazirmatn_500Medium',
    persianBold: 'Vazirmatn_700Bold',
  },
  size: {
    xs: 11,
    sm: 13,
    md: 15,
    lg: 17,
    xl: 20,
    xxl: 24,
    hero: 28,
  },
  lineHeight: {
    xs: 16,
    sm: 18,
    md: 22,
    lg: 24,
    xl: 28,
    xxl: 32,
    hero: 34,
  },
} as const;

export interface MidnightAtlasTheme {
  mode: ResolvedThemeMode;
  colors: MidnightAtlasColors;
  spacing: typeof SPACING;
  radii: typeof RADII;
  iconSizes: typeof ICON_SIZES;
  typography: typeof TYPOGRAPHY;
}

export function createTheme(mode: ResolvedThemeMode): MidnightAtlasTheme {
  return {
    mode,
    colors: mode === 'dark' ? DARK_THEME_COLORS : LIGHT_THEME_COLORS,
    spacing: SPACING,
    radii: RADII,
    iconSizes: ICON_SIZES,
    typography: TYPOGRAPHY,
  };
}
