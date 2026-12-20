import React, { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import { useTheme } from '../theme/ThemeProvider';

export type PillTone =
  | 'accent'
  | 'secondary'
  | 'warning'
  | 'danger'
  | 'warmth'
  | 'neutral';

interface StatusPillProps {
  label: string;
  tone?: PillTone;
  dot?: boolean;
  pulse?: boolean;
}

export function StatusPill({
  label,
  tone = 'neutral',
  dot = false,
  pulse = false,
}: StatusPillProps) {
  const { theme } = useTheme();
  const pulseScale = useSharedValue(1);

  useEffect(() => {
    if (!pulse || !dot) {
      pulseScale.value = 1;
      return;
    }
    pulseScale.value = withRepeat(
      withSequence(
        withTiming(1.35, { duration: 650 }),
        withTiming(1, { duration: 650 }),
      ),
      -1,
      false,
    );
  }, [pulse, dot, pulseScale]);

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulseScale.value }],
  }));

  const palette = {
    accent: { bg: theme.colors.accentSubtle, fg: theme.colors.primaryAccent },
    secondary: {
      bg: theme.colors.secondaryAccentSubtle,
      fg: theme.colors.secondaryAccent,
    },
    warning: { bg: theme.colors.warningSubtle, fg: theme.colors.warning },
    danger: { bg: theme.colors.dangerSubtle, fg: theme.colors.danger },
    warmth: {
      bg: theme.colors.partnerWarmthSubtle,
      fg: theme.colors.partnerWarmth,
    },
    neutral: { bg: theme.colors.elevatedSurface, fg: theme.colors.secondaryText },
  }[tone];

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: palette.bg,
          borderRadius: theme.radii.pill,
        },
      ]}
    >
      {dot ? (
        <Animated.View
          style={[styles.dot, { backgroundColor: palette.fg }, dotStyle]}
        />
      ) : null}
      <Text
        style={[
          styles.label,
          {
            color: palette.fg,
            fontFamily: theme.typography.fontFamily.semibold,
          },
        ]}
        numberOfLines={1}
      >
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    gap: 6,
    alignSelf: 'flex-start',
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  label: {
    fontSize: 12,
    lineHeight: 16,
  },
});
