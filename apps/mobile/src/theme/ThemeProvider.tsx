import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, Appearance, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  MidnightAtlasTheme,
  ResolvedThemeMode,
  THEME_PRESETS,
  ThemePreference,
  ThemePresetId,
  createTheme,
} from './tokens';

const THEME_STORAGE_KEY = 'beside.theme_preference';
const PRESET_STORAGE_KEY = 'beside.theme_preset';

interface ThemeContextValue {
  theme: MidnightAtlasTheme;
  preference: ThemePreference;
  preset: ThemePresetId;
  resolvedMode: ResolvedThemeMode;
  setPreference: (next: ThemePreference) => void;
  setPreset: (next: ThemePresetId) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function resolveThemeMode(
  preference: ThemePreference,
  systemScheme: 'light' | 'dark' | null | undefined,
): ResolvedThemeMode {
  if (preference === 'dark') return 'dark';
  if (preference === 'light') return 'light';
  return systemScheme === 'light' ? 'light' : 'dark';
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemScheme = useColorScheme();
  const [preference, setPreferenceState] = useState<ThemePreference>('dark');
  const [preset, setPresetState] = useState<ThemePresetId>('midnight');

  useEffect(() => {
    Appearance.setColorScheme('auto');
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') Appearance.setColorScheme('auto');
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      SecureStore.getItemAsync(THEME_STORAGE_KEY).catch(() => null),
      SecureStore.getItemAsync(PRESET_STORAGE_KEY).catch(() => null),
    ]).then(([storedMode, storedPreset]) => {
      if (!mounted) return;
      if (storedMode === 'system' || storedMode === 'dark' || storedMode === 'light') {
        setPreferenceState(storedMode);
      }
      if (storedPreset && THEME_PRESETS.some((p) => p.id === storedPreset)) {
        setPresetState(storedPreset as ThemePresetId);
      }
    });
    return () => {
      mounted = false;
    };
  }, []);

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(next);
    SecureStore.setItemAsync(THEME_STORAGE_KEY, next).catch(() => {});
  };

  const setPreset = (next: ThemePresetId) => {
    setPresetState(next);
    SecureStore.setItemAsync(PRESET_STORAGE_KEY, next).catch(() => {});
  };

  const resolvedMode = resolveThemeMode(preference, systemScheme);
  const theme = useMemo(() => createTheme(resolvedMode, preset), [resolvedMode, preset]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      preference,
      preset,
      resolvedMode,
      setPreference,
      setPreset,
    }),
    [theme, preference, preset, resolvedMode],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return ctx;
}
