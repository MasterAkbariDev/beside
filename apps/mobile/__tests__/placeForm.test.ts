import { describe, expect, it } from 'vitest';
import {
  resolveCategoryOnNameType,
  resolvePlaceIconTap,
} from '../src/features/places/placeFormHelpers';

describe('place form smart icon behavior', () => {
  it('fills place name when tapping a non-custom icon and name is empty', () => {
    expect(
      resolvePlaceIconTap({
        selectedCategory: 'work',
        currentName: '',
        language: 'en',
      }),
    ).toEqual({ category: 'work', nextName: 'Work' });

    expect(
      resolvePlaceIconTap({
        selectedCategory: 'home',
        currentName: '   ',
        language: 'fa',
      }),
    ).toEqual({ category: 'home', nextName: 'خانه' });
  });

  it('does NOT overwrite existing place name when tapping an icon', () => {
    expect(
      resolvePlaceIconTap({
        selectedCategory: 'work',
        currentName: 'Work Place',
        language: 'en',
      }),
    ).toEqual({ category: 'work', nextName: null });
  });

  it('does not auto-fill name when tapping custom icon', () => {
    expect(
      resolvePlaceIconTap({
        selectedCategory: 'custom',
        currentName: '',
        language: 'en',
      }),
    ).toEqual({ category: 'custom', nextName: null });
  });

  it('defaults to custom icon when user types a name before manually selecting an icon', () => {
    expect(
      resolveCategoryOnNameType({
        currentCategory: 'home',
        iconManuallyPicked: false,
      }),
    ).toBe('custom');

    expect(
      resolveCategoryOnNameType({
        currentCategory: 'work',
        iconManuallyPicked: true,
      }),
    ).toBe('work');
  });
});
