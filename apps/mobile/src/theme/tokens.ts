export type ThemePreference = 'system' | 'dark' | 'light';
export type ResolvedThemeMode = 'dark' | 'light';
export type ThemePresetId =
  | 'midnight'
  | 'love'
  | 'friends'
  | 'ocean'
  | 'sunset'
  | 'minimal';

export interface MidnightAtlasColors {
  background: string;
  surface: string;
  elevatedSurface: string;
  primaryAccent: string;
  secondaryAccent: string;
  primaryText: string;
  secondaryText: string;
  border: string;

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
  partnerWarmth: string;
  partnerWarmthSubtle: string;
  champagne: string;
  champagneSubtle: string;
}

export interface ThemePresetMeta {
  id: ThemePresetId;
  label: string;
  labelFa: string;
  subtitle: string;
  subtitleFa: string;
  swatches: [string, string, string];
}

export const THEME_PRESETS: ThemePresetMeta[] = [
  {
    id: 'midnight',
    label: 'Midnight Rose',
    labelFa: 'رز شبانه',
    subtitle: 'Signature twilight plum, rose quartz & mint',
    subtitleFa: 'تم امضای کنارِ هم با رز و نعنایی',
    swatches: ['#13111C', '#F08A9D', '#72D6B0'],
  },
  {
    id: 'love',
    label: 'Velvet Love',
    labelFa: 'عاشقانه',
    subtitle: 'Warm wine plum, coral rose & soft gold',
    subtitleFa: 'رنگ‌های گرم عاشقانه و رز مخملی',
    swatches: ['#1A1019', '#FF6B93', '#F6C88F'],
  },
  {
    id: 'friends',
    label: 'Friends Aurora',
    labelFa: 'دوستانه',
    subtitle: 'Crisp slate navy, bright sky & aurora mint',
    subtitleFa: 'آبی آسمان و نعنایی شاد برای دوستان',
    swatches: ['#0F1722', '#4FC3F7', '#5CE1B8'],
  },
  {
    id: 'ocean',
    label: 'Ocean Glass',
    labelFa: 'اقیانوسی',
    subtitle: 'Deep sea blue, luminous cyan & seafoam',
    subtitleFa: 'آبی عمیق و فیروزه‌ای آرامش‌بخش',
    swatches: ['#0C1620', '#38BDF8', '#34D399'],
  },
  {
    id: 'sunset',
    label: 'Golden Dusk',
    labelFa: 'غروب طلایی',
    subtitle: 'Warm espresso, sunset amber & dusk pink',
    subtitleFa: 'کهربایی گرم و صورتی غروب',
    swatches: ['#1B1214', '#FB923C', '#F472B6'],
  },
  {
    id: 'minimal',
    label: 'Studio Minimal',
    labelFa: 'مینیمال',
    subtitle: 'Clean neutral slate with calm accents',
    subtitleFa: 'طراحی ساده، مدرن و کم‌رنگ',
    swatches: ['#111114', '#E4E4E7', '#72D6B0'],
  },
];

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 0;
  const g = parseInt(clean.slice(2, 4), 16) || 0;
  const b = parseInt(clean.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const DARK_PRESET_TOKENS: Record<ThemePresetId, MidnightAtlasColors> = {
  midnight: {
    background: '#13111C',
    surface: '#1D192B',
    elevatedSurface: '#28223A',
    primaryAccent: '#F08A9D',
    secondaryAccent: '#72D6B0',
    primaryText: '#F6F2F4',
    secondaryText: '#B6ACC4',
    border: '#37304D',
    success: '#72D6B0',
    warning: '#F0C987',
    danger: '#E87C88',
    info: '#8DBAE8',
    muted: '#7E7491',
    overlay: 'rgba(19, 17, 28, 0.80)',
    cardShadow: 'rgba(6, 4, 14, 0.52)',
    accentSubtle: 'rgba(240, 138, 157, 0.16)',
    secondaryAccentSubtle: 'rgba(114, 214, 176, 0.15)',
    warningSubtle: 'rgba(240, 201, 135, 0.16)',
    dangerSubtle: 'rgba(232, 124, 136, 0.17)',
    partnerWarmth: '#F5A3B3',
    partnerWarmthSubtle: 'rgba(245, 163, 179, 0.18)',
    champagne: '#F0C987',
    champagneSubtle: 'rgba(240, 201, 135, 0.16)',
  },
  love: {
    background: '#1A1019',
    surface: '#261724',
    elevatedSurface: '#342031',
    primaryAccent: '#FF6B93',
    secondaryAccent: '#F6C88F',
    primaryText: '#FFF3F6',
    secondaryText: '#C9B0BC',
    border: '#492C44',
    success: '#7CE0B6',
    warning: '#F6C88F',
    danger: '#FF7082',
    info: '#F4A6C1',
    muted: '#947488',
    overlay: 'rgba(26, 16, 25, 0.82)',
    cardShadow: 'rgba(14, 4, 12, 0.55)',
    accentSubtle: hexToRgba('#FF6B93', 0.18),
    secondaryAccentSubtle: hexToRgba('#F6C88F', 0.16),
    warningSubtle: hexToRgba('#F6C88F', 0.16),
    dangerSubtle: hexToRgba('#FF7082', 0.18),
    partnerWarmth: '#FF8FAF',
    partnerWarmthSubtle: hexToRgba('#FF8FAF', 0.2),
    champagne: '#F6C88F',
    champagneSubtle: hexToRgba('#F6C88F', 0.16),
  },
  friends: {
    background: '#0F1722',
    surface: '#172233',
    elevatedSurface: '#213047',
    primaryAccent: '#4FC3F7',
    secondaryAccent: '#5CE1B8',
    primaryText: '#F0F7FC',
    secondaryText: '#A4B9CE',
    border: '#2E425E',
    success: '#5CE1B8',
    warning: '#FFD166',
    danger: '#F87171',
    info: '#4FC3F7',
    muted: '#6E859E',
    overlay: 'rgba(15, 23, 34, 0.82)',
    cardShadow: 'rgba(4, 10, 18, 0.55)',
    accentSubtle: hexToRgba('#4FC3F7', 0.17),
    secondaryAccentSubtle: hexToRgba('#5CE1B8', 0.16),
    warningSubtle: hexToRgba('#FFD166', 0.15),
    dangerSubtle: hexToRgba('#F87171', 0.16),
    partnerWarmth: '#5CE1B8',
    partnerWarmthSubtle: hexToRgba('#5CE1B8', 0.18),
    champagne: '#FFD166',
    champagneSubtle: hexToRgba('#FFD166', 0.16),
  },
  ocean: {
    background: '#0C1620',
    surface: '#132230',
    elevatedSurface: '#1B2F42',
    primaryAccent: '#38BDF8',
    secondaryAccent: '#34D399',
    primaryText: '#EDF7FD',
    secondaryText: '#9EB8CC',
    border: '#254057',
    success: '#34D399',
    warning: '#FCD34D',
    danger: '#FB7185',
    info: '#38BDF8',
    muted: '#69859C',
    overlay: 'rgba(12, 22, 32, 0.82)',
    cardShadow: 'rgba(3, 8, 16, 0.55)',
    accentSubtle: hexToRgba('#38BDF8', 0.17),
    secondaryAccentSubtle: hexToRgba('#34D399', 0.15),
    warningSubtle: hexToRgba('#FCD34D', 0.15),
    dangerSubtle: hexToRgba('#FB7185', 0.16),
    partnerWarmth: '#34D399',
    partnerWarmthSubtle: hexToRgba('#34D399', 0.18),
    champagne: '#A5B4FC',
    champagneSubtle: hexToRgba('#A5B4FC', 0.16),
  },
  sunset: {
    background: '#1B1214',
    surface: '#261A1D',
    elevatedSurface: '#332428',
    primaryAccent: '#FB923C',
    secondaryAccent: '#F472B6',
    primaryText: '#FFF6F0',
    secondaryText: '#C9B1A8',
    border: '#473135',
    success: '#6EE7B7',
    warning: '#FDE68A',
    danger: '#F87171',
    info: '#F472B6',
    muted: '#8F736B',
    overlay: 'rgba(27, 18, 20, 0.82)',
    cardShadow: 'rgba(14, 6, 8, 0.55)',
    accentSubtle: hexToRgba('#FB923C', 0.17),
    secondaryAccentSubtle: hexToRgba('#F472B6', 0.16),
    warningSubtle: hexToRgba('#FDE68A', 0.16),
    dangerSubtle: hexToRgba('#F87171', 0.17),
    partnerWarmth: '#F472B6',
    partnerWarmthSubtle: hexToRgba('#F472B6', 0.18),
    champagne: '#FDE68A',
    champagneSubtle: hexToRgba('#FDE68A', 0.16),
  },
  minimal: {
    background: '#111114',
    surface: '#1A1A1F',
    elevatedSurface: '#24242B',
    primaryAccent: '#E4E4E7',
    secondaryAccent: '#72D6B0',
    primaryText: '#FAFAFA',
    secondaryText: '#A1A1AA',
    border: '#32323A',
    success: '#72D6B0',
    warning: '#F0C987',
    danger: '#F87171',
    info: '#93C5FD',
    muted: '#71717A',
    overlay: 'rgba(17, 17, 20, 0.82)',
    cardShadow: 'rgba(0, 0, 0, 0.55)',
    accentSubtle: 'rgba(228, 228, 231, 0.13)',
    secondaryAccentSubtle: hexToRgba('#72D6B0', 0.15),
    warningSubtle: hexToRgba('#F0C987', 0.15),
    dangerSubtle: hexToRgba('#F87171', 0.16),
    partnerWarmth: '#E4E4E7',
    partnerWarmthSubtle: 'rgba(228, 228, 231, 0.12)',
    champagne: '#D4D4D8',
    champagneSubtle: 'rgba(212, 212, 216, 0.12)',
  },
};

const LIGHT_PRESET_TOKENS: Record<ThemePresetId, MidnightAtlasColors> = {
  midnight: {
    background: '#F7F3F6',
    surface: '#FFFFFF',
    elevatedSurface: '#F0E9EE',
    primaryAccent: '#C9556F',
    secondaryAccent: '#258B69',
    primaryText: '#1F1824',
    secondaryText: '#665A6C',
    border: '#E2D7DF',
    success: '#258B69',
    warning: '#B57A22',
    danger: '#C44B5A',
    info: '#3B6F9E',
    muted: '#938598',
    overlay: 'rgba(31, 24, 36, 0.42)',
    cardShadow: 'rgba(31, 24, 36, 0.07)',
    accentSubtle: 'rgba(201, 85, 111, 0.11)',
    secondaryAccentSubtle: 'rgba(37, 139, 105, 0.11)',
    warningSubtle: 'rgba(181, 122, 34, 0.11)',
    dangerSubtle: 'rgba(196, 75, 90, 0.11)',
    partnerWarmth: '#C9556F',
    partnerWarmthSubtle: 'rgba(201, 85, 111, 0.12)',
    champagne: '#A97835',
    champagneSubtle: 'rgba(169, 120, 53, 0.12)',
  },
  love: {
    background: '#FFF5F8',
    surface: '#FFFFFF',
    elevatedSurface: '#FCE8EE',
    primaryAccent: '#D93B6B',
    secondaryAccent: '#C47D33',
    primaryText: '#2A1622',
    secondaryText: '#7A5969',
    border: '#F0D3DC',
    success: '#258B69',
    warning: '#C47D33',
    danger: '#C93A4E',
    info: '#B84A77',
    muted: '#A38391',
    overlay: 'rgba(42, 22, 34, 0.42)',
    cardShadow: 'rgba(42, 22, 34, 0.07)',
    accentSubtle: hexToRgba('#D93B6B', 0.11),
    secondaryAccentSubtle: hexToRgba('#C47D33', 0.11),
    warningSubtle: hexToRgba('#C47D33', 0.11),
    dangerSubtle: hexToRgba('#C93A4E', 0.11),
    partnerWarmth: '#D93B6B',
    partnerWarmthSubtle: hexToRgba('#D93B6B', 0.12),
    champagne: '#B6772E',
    champagneSubtle: hexToRgba('#B6772E', 0.11),
  },
  friends: {
    background: '#F2F7FB',
    surface: '#FFFFFF',
    elevatedSurface: '#E4EEF6',
    primaryAccent: '#0284C7',
    secondaryAccent: '#0D9488',
    primaryText: '#112030',
    secondaryText: '#516980',
    border: '#CFE0EC',
    success: '#0D9488',
    warning: '#C48216',
    danger: '#DC2626',
    info: '#0284C7',
    muted: '#7B93A8',
    overlay: 'rgba(17, 32, 48, 0.42)',
    cardShadow: 'rgba(17, 32, 48, 0.07)',
    accentSubtle: hexToRgba('#0284C7', 0.11),
    secondaryAccentSubtle: hexToRgba('#0D9488', 0.11),
    warningSubtle: hexToRgba('#C48216', 0.11),
    dangerSubtle: hexToRgba('#DC2626', 0.11),
    partnerWarmth: '#0D9488',
    partnerWarmthSubtle: hexToRgba('#0D9488', 0.12),
    champagne: '#B47914',
    champagneSubtle: hexToRgba('#B47914', 0.11),
  },
  ocean: {
    background: '#F0F8FC',
    surface: '#FFFFFF',
    elevatedSurface: '#E1F0F7',
    primaryAccent: '#0369A1',
    secondaryAccent: '#059669',
    primaryText: '#0E2433',
    secondaryText: '#4B6B80',
    border: '#C8DFEC',
    success: '#059669',
    warning: '#B47914',
    danger: '#D43D56',
    info: '#0369A1',
    muted: '#7593A6',
    overlay: 'rgba(14, 36, 51, 0.42)',
    cardShadow: 'rgba(14, 36, 51, 0.07)',
    accentSubtle: hexToRgba('#0369A1', 0.11),
    secondaryAccentSubtle: hexToRgba('#059669', 0.11),
    warningSubtle: hexToRgba('#B47914', 0.11),
    dangerSubtle: hexToRgba('#D43D56', 0.11),
    partnerWarmth: '#059669',
    partnerWarmthSubtle: hexToRgba('#059669', 0.12),
    champagne: '#4F46E5',
    champagneSubtle: hexToRgba('#4F46E5', 0.11),
  },
  sunset: {
    background: '#FCF5F0',
    surface: '#FFFFFF',
    elevatedSurface: '#F5E8DE',
    primaryAccent: '#D95B16',
    secondaryAccent: '#C0267D',
    primaryText: '#2A1812',
    secondaryText: '#78584D',
    border: '#E9D3C5',
    success: '#1D8F68',
    warning: '#B87211',
    danger: '#C83B3B',
    info: '#C0267D',
    muted: '#9D7F74',
    overlay: 'rgba(42, 24, 18, 0.42)',
    cardShadow: 'rgba(42, 24, 18, 0.07)',
    accentSubtle: hexToRgba('#D95B16', 0.11),
    secondaryAccentSubtle: hexToRgba('#C0267D', 0.11),
    warningSubtle: hexToRgba('#B87211', 0.11),
    dangerSubtle: hexToRgba('#C83B3B', 0.11),
    partnerWarmth: '#C0267D',
    partnerWarmthSubtle: hexToRgba('#C0267D', 0.12),
    champagne: '#B87211',
    champagneSubtle: hexToRgba('#B87211', 0.11),
  },
  minimal: {
    background: '#F4F4F5',
    surface: '#FFFFFF',
    elevatedSurface: '#E9E9EC',
    primaryAccent: '#18181B',
    secondaryAccent: '#15803D',
    primaryText: '#18181B',
    secondaryText: '#52525B',
    border: '#D4D4D8',
    success: '#15803D',
    warning: '#A16207',
    danger: '#DC2626',
    info: '#2563EB',
    muted: '#71717A',
    overlay: 'rgba(24, 24, 27, 0.42)',
    cardShadow: 'rgba(24, 24, 27, 0.06)',
    accentSubtle: 'rgba(24, 24, 27, 0.08)',
    secondaryAccentSubtle: hexToRgba('#15803D', 0.10),
    warningSubtle: hexToRgba('#A16207', 0.10),
    dangerSubtle: hexToRgba('#DC2626', 0.10),
    partnerWarmth: '#18181B',
    partnerWarmthSubtle: 'rgba(24, 24, 27, 0.08)',
    champagne: '#52525B',
    champagneSubtle: 'rgba(82, 82, 91, 0.10)',
  },
};

export const DARK_THEME_COLORS: MidnightAtlasColors = DARK_PRESET_TOKENS.midnight;
export const LIGHT_THEME_COLORS: MidnightAtlasColors = LIGHT_PRESET_TOKENS.midnight;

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
  sm: 12,
  card: 18,
  cardLg: 22,
  sheet: 26,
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
  preset: ThemePresetId;
  colors: MidnightAtlasColors;
  spacing: typeof SPACING;
  radii: typeof RADII;
  iconSizes: typeof ICON_SIZES;
  typography: typeof TYPOGRAPHY;
}

export function createTheme(
  mode: ResolvedThemeMode,
  preset: ThemePresetId = 'midnight',
): MidnightAtlasTheme {
  const safePreset: ThemePresetId =
    preset in DARK_PRESET_TOKENS ? preset : 'midnight';
  return {
    mode,
    preset: safePreset,
    colors:
      mode === 'dark'
        ? DARK_PRESET_TOKENS[safePreset]
        : LIGHT_PRESET_TOKENS[safePreset],
    spacing: SPACING,
    radii: RADII,
    iconSizes: ICON_SIZES,
    typography: TYPOGRAPHY,
  };
}
