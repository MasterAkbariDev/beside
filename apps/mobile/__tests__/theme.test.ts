import { describe, expect, it } from 'vitest';
import {
  createTheme,
  DARK_THEME_COLORS,
  LIGHT_THEME_COLORS,
} from '../src/theme/tokens';

describe('Midnight Atlas theme tokens', () => {
  it('defines warm twilight-rose dark theme palette', () => {
    const dark = createTheme('dark');
    expect(dark.mode).toBe('dark');
    expect(dark.colors.background).toBe('#1B1826');
    expect(dark.colors.surface).toBe('#242032');
    expect(dark.colors.elevatedSurface).toBe('#2E2940');
    expect(dark.colors.primaryAccent).toBe('#F08A9D');
    expect(dark.colors.secondaryAccent).toBe('#8DBAE8');
    expect(dark.colors.primaryText).toBe('#F6F2F4');
    expect(dark.colors.secondaryText).toBe('#B2A8BE');
    expect(dark.colors.border).toBe('#3E3754');
    expect(dark.colors).toEqual(DARK_THEME_COLORS);
  });

  it('defines soft porcelain-rose light theme palette', () => {
    const light = createTheme('light');
    expect(light.mode).toBe('light');
    expect(light.colors.background).toBe('#F6F2F4');
    expect(light.colors.surface).toBe('#FCF9FA');
    expect(light.colors.elevatedSurface).toBe('#EFE8EB');
    expect(light.colors.primaryAccent).toBe('#C9556F');
    expect(light.colors.secondaryAccent).toBe('#4C7397');
    expect(light.colors.primaryText).toBe('#231B24');
    expect(light.colors.secondaryText).toBe('#6D606B');
    expect(light.colors.border).toBe('#E3D8DD');
    expect(light.colors).toEqual(LIGHT_THEME_COLORS);
  });
});
