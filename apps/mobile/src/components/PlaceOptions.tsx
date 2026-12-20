import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppLanguage, fontForLang, translatePlaceCategory } from '../i18n/translations';
import { PlaceCategory } from '../types/domain';
import { useTheme } from '../theme/ThemeProvider';
import { PlaceIllustration } from './PlaceIllustration';

const ICONS: PlaceCategory[] = ['home', 'work', 'university', 'gym', 'cafe', 'park', 'heart', 'custom'];

export function PlaceNameSuggestions({
  language,
  onSelect,
}: {
  language: AppLanguage;
  onSelect: (name: string) => void;
}) {
  const { theme } = useTheme();
  const names = ICONS.filter((icon) => icon !== 'custom').map((icon) =>
    translatePlaceCategory(icon, language),
  );

  return (
    <View>
      <Text style={[styles.label, { color: theme.colors.secondaryText, fontFamily: fontForLang(language, 'semibold') }]}>
        {language === 'fa' ? 'نام‌های پیشنهادی' : 'Suggested names'}
      </Text>
      <View style={styles.names}>
        {names.map((name) => (
          <Pressable
            key={name}
            onPress={() => onSelect(name)}
            style={[styles.name, { backgroundColor: theme.colors.elevatedSurface, borderRadius: theme.radii.pill }]}
          >
            <Text style={{ color: theme.colors.primaryText, fontFamily: fontForLang(language, 'medium'), fontSize: 12 }}>{name}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

export function PlaceIconPicker({
  language,
  value,
  onSelect,
}: {
  language: AppLanguage;
  value: PlaceCategory;
  onSelect: (category: PlaceCategory) => void;
}) {
  const { theme } = useTheme();
  return (
    <View style={styles.grid}>
      {ICONS.map((icon) => {
        const selected = icon === value;
        const label = translatePlaceCategory(icon, language);
        return (
          <Pressable
            key={icon}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onSelect(icon)}
            style={[styles.icon, {
              backgroundColor: selected ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
              borderColor: selected ? theme.colors.primaryAccent : theme.colors.border,
              borderRadius: theme.radii.sm,
            }]}
          >
            <PlaceIllustration category={icon} size={28} />
            <Text style={{ color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold'), fontSize: 11 }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 12, marginTop: 10, marginBottom: 6 },
  names: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  name: { paddingHorizontal: 10, paddingVertical: 6 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  icon: { width: '23%', alignItems: 'center', paddingVertical: 8, gap: 4, borderWidth: 1.5 },
});
