import { AppLanguage, translatePlaceCategory } from '../../i18n/translations';
import { PlaceCategory } from '../../types/domain';

/**
 * Resolves the updated place name & category when the user taps an icon.
 * - Only fills the place name when the name field is currently empty (and the icon isn't 'custom').
 * - Never overwrites a name the user already typed (e.g. "Work Place" stays "Work Place").
 */
export function resolvePlaceIconTap(params: {
  selectedCategory: PlaceCategory;
  currentName: string;
  language: AppLanguage;
}): { category: PlaceCategory; nextName: string | null } {
  const { selectedCategory, currentName, language } = params;
  if (currentName.trim().length === 0 && selectedCategory !== 'custom') {
    return {
      category: selectedCategory,
      nextName: translatePlaceCategory(selectedCategory, language),
    };
  }
  return { category: selectedCategory, nextName: null };
}

/**
 * Resolves category when user types a place name.
 * - If the user has not manually chosen an icon yet, selects 'custom' by default.
 */
export function resolveCategoryOnNameType(params: {
  currentCategory: PlaceCategory;
  iconManuallyPicked: boolean;
}): PlaceCategory {
  if (!params.iconManuallyPicked) {
    return 'custom';
  }
  return params.currentCategory;
}
