import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeProvider';
import { useAppStore } from '../stores/useAppStore';
import { getTranslations } from '../i18n/translations';
import {
  ColoredChatTabIcon,
  ColoredHistoryTabIcon,
  ColoredHubTabIcon,
  ColoredMapTabIcon,
  ColoredPlacesTabIcon,
  ColoredSleepTabIcon,
} from './ColoredIcons';

interface TabBarProps {
  state: {
    index: number;
    routes: { key: string; name: string }[];
  };
  emitter: {
    emit: (options: {
      type: 'tabPress';
      target: string;
      canPreventDefault: true;
    }) => { defaultPrevented: boolean };
  };
  navigateToTab: (routeKey: string) => void;
}

export function CustomTabBar({ state, emitter, navigateToTab }: TabBarProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const unreadCount = useAppStore((s) => s.unreadChatCount);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);

  const labelForRoute = (name: string) => {
    switch (name) {
      case 'index':
        return t.tabs.map;
      case 'chat':
        return t.tabs.chat;
      case 'hub':
        return language === 'fa' ? 'فضا' : 'Hub';
      case 'history':
        return t.tabs.history;
      case 'places':
        return t.tabs.places;
      case 'sleep':
        return t.tabs.sleep;
      default:
        return name;
    }
  };

  const renderIcon = (name: string, active: boolean) => {
    switch (name) {
      case 'index':
        return <ColoredMapTabIcon active={active} />;
      case 'chat':
        return <ColoredChatTabIcon active={active} />;
      case 'hub':
        return <ColoredHubTabIcon active={active} />;
      case 'history':
        return <ColoredHistoryTabIcon active={active} />;
      case 'places':
        return <ColoredPlacesTabIcon active={active} />;
      case 'sleep':
        return <ColoredSleepTabIcon active={active} />;
      default:
        return <ColoredMapTabIcon active={active} />;
    }
  };

  const visibleRoutes = state.routes.filter((r) => r.name !== 'sleep');

  return (
    <View
      style={[
        styles.wrapper,
        {
          paddingBottom: Math.max(insets.bottom, 6),
          backgroundColor: theme.colors.surface,
          borderTopColor: theme.colors.border,
        },
      ]}
    >
      <View style={styles.bar}>
        {visibleRoutes.map((route) => {
          const index = state.routes.findIndex((r) => r.key === route.key);
          const isFocused =
            state.index === index ||
            (route.name === 'history' && state.routes[state.index]?.name === 'sleep');
          const label = labelForRoute(route.name);
          const color = isFocused
            ? theme.colors.primaryAccent
            : theme.colors.secondaryText;

          const onPress = () => {
            const event = emitter.emit({
              type: 'tabPress',
              target: route.key,
              canPreventDefault: true,
            });
            if (!isFocused && !event.defaultPrevented) {
              navigateToTab(route.key);
            }
          };

          return (
            <Pressable
              key={route.key}
              accessibilityRole="button"
              accessibilityState={isFocused ? { selected: true } : {}}
              accessibilityLabel={label}
              onPress={onPress}
              style={[
                styles.tabItem,
                isFocused && {
                  backgroundColor: theme.colors.accentSubtle,
                  borderRadius: theme.radii.card,
                },
              ]}
            >
              <View style={styles.iconWrap}>
                {renderIcon(route.name, isFocused)}
                {route.name === 'chat' && unreadCount > 0 ? (
                  <View
                    style={[
                      styles.badge,
                      { backgroundColor: theme.colors.primaryAccent },
                    ]}
                  />
                ) : null}
              </View>
              <Text
                style={[
                  styles.label,
                  {
                    color,
                    fontFamily:
                      language === 'fa'
                        ? theme.typography.fontFamily.persianMedium
                        : isFocused
                          ? theme.typography.fontFamily.semibold
                          : theme.typography.fontFamily.medium,
                  },
                ]}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  bar: {
    flexDirection: 'row',
    paddingHorizontal: 10,
    paddingTop: 7,
    paddingBottom: 3,
    gap: 2,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 8,
    gap: 4,
  },
  iconWrap: {
    position: 'relative',
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -4,
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  label: {
    fontSize: 11,
    lineHeight: 14,
  },
});
