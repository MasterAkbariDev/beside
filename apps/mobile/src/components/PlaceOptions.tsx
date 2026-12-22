import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppLanguage, fontForLang, translatePlaceCategory } from '../i18n/translations';
import { PlaceCategory } from '../types/domain';
import { useTheme } from '../theme/ThemeProvider';
import { PlaceIllustration } from './PlaceIllustration';

const ICONS: PlaceCategory[] = ['home', 'work', 'university', 'gym', 'cafe', 'park', 'heart', 'custom'];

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
            style={[
              styles.icon,
              {
                backgroundColor: selected ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                borderColor: selected ? theme.colors.primaryAccent : theme.colors.border,
                borderRadius: theme.radii.sm,
              },
            ]}
          >
            <PlaceIllustration category={icon} size={28} />
            <Text style={{ color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold'), fontSize: 11 }}>
              {label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  icon: { width: '23%', alignItems: 'center', paddingVertical: 8, gap: 4, borderWidth: 1.5 },
});
