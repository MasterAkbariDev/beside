import React from 'react';
import { StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

interface SurfaceCardProps {
  children: React.ReactNode;
  elevated?: boolean;
  style?: StyleProp<ViewStyle>;
  padding?: number;
}

export function SurfaceCard({
  children,
  elevated = false,
  style,
  padding,
}: SurfaceCardProps) {
  const { theme } = useTheme();
  return (
    <View
      style={[
        styles.card,
        {
          backgroundColor: elevated
            ? theme.colors.elevatedSurface
            : theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radii.card,
          padding: padding ?? theme.spacing.md,
          shadowColor: theme.colors.cardShadow,
        },
        style,
      ]}
    >
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderWidth: 1,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 10,
    elevation: 2,
  },
});
