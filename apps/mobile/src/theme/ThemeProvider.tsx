import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { AppState, Appearance, useColorScheme } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  MidnightAtlasTheme,
  ResolvedThemeMode,
  ThemePreference,
  createTheme,
} from './tokens';

const THEME_STORAGE_KEY = 'beside.theme_preference';

interface ThemeContextValue {
  theme: MidnightAtlasTheme;
  preference: ThemePreference;
  resolvedMode: ResolvedThemeMode;
  setPreference: (next: ThemePreference) => void;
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
  const [preference, setPreferenceState] = useState<ThemePreference>('system');

  useEffect(() => {
    // Older Android builds start with a light-only native appearance override.
    // Restore the device setting so useColorScheme receives system changes.
    Appearance.setColorScheme('auto');
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') Appearance.setColorScheme('auto');
    });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    let mounted = true;
    SecureStore.getItemAsync(THEME_STORAGE_KEY)
      .then((stored) => {
        if (!mounted) return;
        if (stored === 'system' || stored === 'dark' || stored === 'light') {
          setPreferenceState(stored);
        }
      })
      .catch(() => {
        // Fallback silently to system if SecureStore is unavailable in web/test
      });
    return () => {
      mounted = false;
    };
  }, []);

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(next);
    SecureStore.setItemAsync(THEME_STORAGE_KEY, next).catch(() => {});
  };

  const resolvedMode = resolveThemeMode(preference, systemScheme);
  const theme = useMemo(() => createTheme(resolvedMode), [resolvedMode]);

  const value = useMemo<ThemeContextValue>(
    () => ({
      theme,
      preference,
      resolvedMode,
      setPreference,
    }),
    [theme, preference, resolvedMode],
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
