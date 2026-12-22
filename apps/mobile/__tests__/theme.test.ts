import { describe, expect, it } from 'vitest';
import {
  createTheme,
  DARK_THEME_COLORS,
  LIGHT_THEME_COLORS,
  THEME_PRESETS,
} from '../src/theme/tokens';

describe('Beside theme tokens & presets', () => {
  it('defines icon-matched Midnight Rose dark palette by default', () => {
    const dark = createTheme('dark');
    expect(dark.mode).toBe('dark');
    expect(dark.preset).toBe('midnight');
    expect(dark.colors.background).toBe('#13111C');
    expect(dark.colors.primaryAccent).toBe('#F08A9D');
    expect(dark.colors.secondaryAccent).toBe('#72D6B0');
    expect(dark.colors).toEqual(DARK_THEME_COLORS);
  });

  it('defines soft Midnight Rose light palette', () => {
    const light = createTheme('light');
    expect(light.mode).toBe('light');
    expect(light.preset).toBe('midnight');
    expect(light.colors.background).toBe('#F7F3F6');
    expect(light.colors.primaryAccent).toBe('#C9556F');
    expect(light.colors).toEqual(LIGHT_THEME_COLORS);
  });

  it('supports distinct Love, Friends, Ocean, Sunset, and Minimal presets', () => {
    expect(THEME_PRESETS.length).toBeGreaterThanOrEqual(6);
    const accents = new Set(THEME_PRESETS.map((p) => createTheme('dark', p.id).colors.primaryAccent));
    expect(accents.size).toBe(THEME_PRESETS.length);
  });
});
