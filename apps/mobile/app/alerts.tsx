import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  BatteryWarning,
  Bell,
  Check,
  CheckCheck,
  Clock,
  MapPin,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { formatRelativeTime } from '../src/utils/format';
import { useNow } from '../src/hooks/useNow';
import { fontForLang, getTranslations, localizeSystemEventText } from '../src/i18n/translations';
import { PairAlert } from '../src/types/domain';

type AlertFilter = 'all' | 'geofence' | 'safety' | 'device';

export default function AlertsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const alerts = useAppStore((s) => s.alerts);
  const markAlertRead = useAppStore((s) => s.markAlertRead);
  const markAllAlertsRead = useAppStore((s) => s.markAllAlertsRead);
  const unreadCount = alerts.filter((a) => !a.isRead).length;
  const safetyRequestPending = useAppStore((s) => s.safetyRequestPending);
  const acceptSafetyRequest = useAppStore((s) => s.acceptSafetyRequest);
  const snoozeSafetyRequest = useAppStore((s) => s.snoozeSafetyRequest);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);
  const nowMs = useNow(15_000);

  const [filter, setFilter] = useState<AlertFilter>('all');

  const grouped = useMemo(() => {
    const placeAlerts = alerts.filter((a) => a.category === 'geofence');
    const safetyAlerts = alerts.filter(
      (a) => a.category === 'safety' || a.category === 'check_in',
    );
    const deviceAlerts = alerts.filter(
      (a) => a.category === 'battery' || a.category === 'status',
    );
    return { placeAlerts, safetyAlerts, deviceAlerts };
  }, [alerts]);

  const FILTERS: { key: AlertFilter; label: string }[] = [
    { key: 'all', label: t.alerts.all },
    { key: 'geofence', label: t.alerts.places },
    { key: 'safety', label: t.alerts.safety },
    { key: 'device', label: t.alerts.device },
  ];

  const renderPlaceAlert = (alert: PairAlert) => (
    <Pressable
      key={alert.id}
      onPress={() => markAlertRead(alert.id)}
      style={[
        styles.placeBanner,
        {
          backgroundColor: alert.isRead
            ? theme.colors.surface
            : theme.colors.elevatedSurface,
          borderColor: alert.isRead
            ? theme.colors.border
            : theme.colors.primaryAccent,
          opacity: alert.isRead ? 0.65 : 1,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <View
        style={[
          styles.roundIcon,
          { backgroundColor: theme.colors.accentSubtle },
        ]}
      >
        <MapPin size={17} color={theme.colors.primaryAccent} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {!alert.isRead ? (
            <View
              style={{
                width: 7,
                height: 7,
                borderRadius: 3.5,
                backgroundColor: theme.colors.primaryAccent,
              }}
            />
          ) : null}
          <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: alert.isRead ? '500' : '700' }}>
            {alert.title}
          </Text>
        </View>
        <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
          {alert.description}
        </Text>
      </View>
      <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
        {formatRelativeTime(alert.timestamp, nowMs, language)}
      </Text>
    </Pressable>
  );

  const renderSafetyAlert = (alert: PairAlert) => (
    <Pressable
      key={alert.id}
      onPress={() => markAlertRead(alert.id)}
      style={[
        styles.safetyStrip,
        {
          backgroundColor: alert.isRead
            ? theme.colors.surface
            : theme.colors.elevatedSurface,
          borderLeftColor: alert.isRead
            ? theme.colors.muted
            : theme.colors.partnerWarmth,
          opacity: alert.isRead ? 0.65 : 1,
          borderRadius: theme.radii.sm,
        },
      ]}
    >
      <Bell size={15} color={alert.isRead ? theme.colors.muted : theme.colors.partnerWarmth} />
      <View style={{ flex: 1 }}>
        <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: alert.isRead ? '500' : '700' }}>
          {alert.title}
        </Text>
        <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
          {formatRelativeTime(alert.timestamp, nowMs, language)}
        </Text>
      </View>
    </Pressable>
  );

  const renderDeviceAlert = (alert: PairAlert) => (
    <Pressable
      key={alert.id}
      onPress={() => markAlertRead(alert.id)}
      style={[
        styles.placeBanner,
        {
          backgroundColor: alert.isRead
            ? theme.colors.surface
            : theme.colors.elevatedSurface,
          borderColor: alert.isRead
            ? theme.colors.border
            : alert.severity === 'warning'
              ? theme.colors.warning
              : theme.colors.secondaryAccent,
          opacity: alert.isRead ? 0.65 : 1,
          borderRadius: theme.radii.card,
        },
      ]}
    >
      <View
        style={[
          styles.iconBox,
          {
            backgroundColor:
              alert.severity === 'warning'
                ? theme.colors.warningSubtle
                : theme.colors.secondaryAccentSubtle,
          },
        ]}
      >
        {alert.category === 'battery' ? (
          <BatteryWarning size={17} color={theme.colors.warning} />
        ) : (
          <ShieldAlert size={17} color={theme.colors.secondaryAccent} />
        )}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: alert.isRead ? '500' : '700' }}>
          {alert.title}
        </Text>
        <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
          {alert.description}
        </Text>
        <Text style={{ color: theme.colors.muted, fontSize: 11, marginTop: 2 }}>
          {formatRelativeTime(alert.timestamp, nowMs, language)}
        </Text>
      </View>
    </Pressable>
  );

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={styles.header}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={{ marginRight: 10 }}>
          <ArrowLeft size={20} color={theme.colors.primaryText} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: theme.typography.fontFamily.bold,
              },
            ]}
          >
            {t.alerts.title}
          </Text>
          <Text
            style={[styles.subtitle, { color: theme.colors.secondaryText }]}
          >
            {t.alerts.subtitle}
          </Text>
        </View>
        {unreadCount > 0 ? (
          <SnappyPressable
            onPress={markAllAlertsRead}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 5,
              paddingHorizontal: 11,
              paddingVertical: 7,
              borderRadius: 12,
              borderWidth: 1,
              backgroundColor: theme.colors.elevatedSurface,
              borderColor: theme.colors.primaryAccent,
            }}
          >
            <CheckCheck size={16} color={theme.colors.primaryAccent} />
            <Text
              style={{
                color: theme.colors.primaryAccent,
                fontSize: 11,
                fontWeight: '700',
                fontFamily: fontForLang(language, 'semibold'),
              }}
            >
              {t.alerts.markAllRead}
            </Text>
          </SnappyPressable>
        ) : null}
      </View>

      <View style={styles.filterRow}>
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active
                    ? theme.colors.primaryAccent
                    : theme.colors.surface,
                  borderColor: active
                    ? theme.colors.primaryAccent
                    : theme.colors.border,
                  borderRadius: theme.radii.pill,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? '#121016' : theme.colors.primaryText,
                  fontSize: 12,
                  fontWeight: '600',
                }}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Interactive Safety Check-in Request */}
        {safetyRequestPending ? (
          <SurfaceCard elevated>
            <View style={styles.safetyTop}>
              <ShieldCheck size={20} color={theme.colors.champagne} />
              <View style={styles.safetyCol}>
                <Text
                  style={[
                    styles.safetyTitle,
                    {
                      color: theme.colors.primaryText,
                      fontFamily: theme.typography.fontFamily.bold,
                    },
                  ]}
                >
                  {t.alerts.safetyTitle}
                </Text>
                <Text
                  style={[
                    styles.safetySub,
                    { color: theme.colors.secondaryText },
                  ]}
                >
                  {t.alerts.safetyPrompt} (A missed check-in is not proof of an
                  emergency.)
                </Text>
              </View>
            </View>
            <View style={styles.safetyActions}>
              <SnappyPressable
                onPress={acceptSafetyRequest}
                style={[
                  styles.acceptBtn,
                  {
                    backgroundColor: theme.colors.primaryAccent,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Check size={14} color="#121016" />
                <Text
                  style={{ color: '#121016', fontSize: 13, fontWeight: '700' }}
                >
                  {t.alerts.acceptSafe}
                </Text>
              </SnappyPressable>
              <SnappyPressable
                onPress={snoozeSafetyRequest}
                style={[
                  styles.snoozeBtn,
                  {
                    backgroundColor: theme.colors.surface,
                    borderColor: theme.colors.border,
                    borderRadius: theme.radii.pill,
                  },
                ]}
              >
                <Clock size={13} color={theme.colors.secondaryText} />
                <Text
                  style={{
                    color: theme.colors.secondaryText,
                    fontSize: 12,
                    fontWeight: '600',
                  }}
                >
                  {t.alerts.snooze}
                </Text>
              </SnappyPressable>
            </View>
          </SurfaceCard>
        ) : null}

        {/* Section 1: Partner Place Events */}
        {(filter === 'all' || filter === 'geofence') &&
        grouped.placeAlerts.length > 0 ? (
          <View style={styles.groupBlock}>
            <Text style={[styles.groupTitle, { color: theme.colors.primaryAccent }]}>
              PARTNER PLACES ({grouped.placeAlerts.length})
            </Text>
            {grouped.placeAlerts.map(renderPlaceAlert)}
          </View>
        ) : null}

        {/* Section 2: Safety & Check-in Timeline */}
        {(filter === 'all' || filter === 'safety') &&
        grouped.safetyAlerts.length > 0 ? (
          <View style={styles.groupBlock}>
            <Text style={[styles.groupTitle, { color: theme.colors.partnerWarmth }]}>
              SAFETY & CHECK-INS ({grouped.safetyAlerts.length})
            </Text>
            {grouped.safetyAlerts.map(renderSafetyAlert)}
          </View>
        ) : null}

        {/* Section 3: Device & Tracking Status */}
        {(filter === 'all' || filter === 'device') &&
        grouped.deviceAlerts.length > 0 ? (
          <View style={styles.groupBlock}>
            <Text style={[styles.groupTitle, { color: theme.colors.secondaryAccent }]}>
              DEVICE & TRACKING ({grouped.deviceAlerts.length})
            </Text>
            {grouped.deviceAlerts.map(renderDeviceAlert)}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  title: { fontSize: 22, lineHeight: 28 },
  subtitle: { fontSize: 13 },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    paddingBottom: 8,
  },
  filterChip: { paddingHorizontal: 14, paddingVertical: 6, borderWidth: 1 },
  scrollContent: { padding: 16, gap: 16, paddingBottom: 110 },
  groupBlock: { gap: 8 },
  groupTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.7 },
  placeBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderWidth: 1,
  },
  roundIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  safetyStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderLeftWidth: 3,
  },
  safetyTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  safetyCol: { flex: 1, gap: 3 },
  safetyTitle: { fontSize: 15 },
  safetySub: { fontSize: 12, lineHeight: 17 },
  safetyActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  acceptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  snoozeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderWidth: 1,
  },
  alertRow: { flexDirection: 'row', gap: 12 },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
