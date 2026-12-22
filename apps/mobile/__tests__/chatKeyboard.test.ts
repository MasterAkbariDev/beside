import { describe, expect, it } from 'vitest';
import { shouldHideQuickCheckIns } from '../src/features/chat/quickBarVisibility';

describe('Chat quick check-in visibility contract', () => {
  it('hides quick check-ins only when composer is focused AND keyboard is visible', () => {
    expect(shouldHideQuickCheckIns(false, false)).toBe(false);
    expect(shouldHideQuickCheckIns(false, true)).toBe(false); // e.g. search input focused
    expect(shouldHideQuickCheckIns(true, false)).toBe(false); // e.g. Android back dismissed keyboard
    expect(shouldHideQuickCheckIns(true, true)).toBe(true);
  });
});
