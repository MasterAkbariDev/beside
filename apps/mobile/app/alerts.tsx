import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  BatteryWarning,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Clock,
  HeartHandshake,
  MapPin,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { formatLocalDateKey, formatRelativeTime } from '../src/utils/format';
import { useNow } from '../src/hooks/useNow';
import {
  fontForLang,
  getTranslations,
  localizeSystemEventText,
} from '../src/i18n/translations';
import { PairAlert } from '../src/types/domain';
import { deduplicateAlerts } from '../src/features/alerts/alertFilters';

type AlertFilter = 'all' | 'geofence' | 'safety' | 'device';

function alertBucketLabel(iso: string, todayKey: string, yesterdayKey: string, isFa: boolean): 'today' | 'yesterday' | 'earlier' {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return 'earlier';
  const key = formatLocalDateKey(new Date(ms));
  if (key === todayKey) return 'today';
  if (key === yesterdayKey) return 'yesterday';
  return 'earlier';
}

export default function AlertsScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const rawAlerts = useAppStore((s) => s.alerts);
  const partner = useAppStore((s) => s.partner);
  const partnerMessages = useAppStore((s) => s.partnerMessages);
  const alerts = useMemo(
    () =>
      deduplicateAlerts(rawAlerts, {
        partnerName: partner.name,
        partnerMessages,
        excludeChat: true,
      }),
    [rawAlerts, partner.name, partnerMessages],
  );
  const markAlertRead = useAppStore((s) => s.markAlertRead);
  const markAllAlertsRead = useAppStore((s) => s.markAllAlertsRead);
  const safetyRequestPending = useAppStore((s) => s.safetyRequestPending);
  const acceptSafetyRequest = useAppStore((s) => s.acceptSafetyRequest);
  const snoozeSafetyRequest = useAppStore((s) => s.snoozeSafetyRequest);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);
  const isFa = language === 'fa';
  const nowMs = useNow(15_000);

  const [filter, setFilter] = useState<AlertFilter>('all');

  const unreadCount = useMemo(() => alerts.filter((a) => !a.isRead).length, [alerts]);

  const counts = useMemo(() => ({
    all: alerts.length,
    geofence: alerts.filter((a) => a.category === 'geofence').length,
    safety: alerts.filter((a) => a.category === 'safety' || a.category === 'check_in').length,
    device: alerts.filter((a) => a.category === 'battery' || a.category === 'status').length,
  }), [alerts]);

  const filteredAlerts = useMemo(() => {
    const sorted = [...alerts].sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
    if (filter === 'all') return sorted;
    if (filter === 'geofence') return sorted.filter((a) => a.category === 'geofence');
    if (filter === 'safety') return sorted.filter((a) => a.category === 'safety' || a.category === 'check_in');
    return sorted.filter((a) => a.category === 'battery' || a.category === 'status');
  }, [alerts, filter]);

  const sections = useMemo(() => {
    const todayKey = formatLocalDateKey(new Date(nowMs));
    const yDate = new Date(nowMs);
    yDate.setDate(yDate.getDate() - 1);
    const yesterdayKey = formatLocalDateKey(yDate);

    const today: PairAlert[] = [];
    const yesterday: PairAlert[] = [];
    const earlier: PairAlert[] = [];

    for (const a of filteredAlerts) {
      const b = alertBucketLabel(a.timestamp, todayKey, yesterdayKey, isFa);
      if (b === 'today') today.push(a);
      else if (b === 'yesterday') yesterday.push(a);
      else earlier.push(a);
    }

    return [
      { key: 'today', label: isFa ? 'امروز' : 'Today', items: today },
      { key: 'yesterday', label: isFa ? 'دیروز' : 'Yesterday', items: yesterday },
      { key: 'earlier', label: isFa ? 'گذشته' : 'Earlier', items: earlier },
    ].filter((s) => s.items.length > 0);
  }, [filteredAlerts, nowMs, isFa]);

  const FILTERS: { key: AlertFilter; label: string; count: number }[] = [
    { key: 'all', label: t.alerts.all, count: counts.all },
    { key: 'geofence', label: t.alerts.places, count: counts.geofence },
    { key: 'safety', label: t.alerts.safety, count: counts.safety },
    { key: 'device', label: t.alerts.device, count: counts.device },
  ];

  const visualForAlert = (alert: PairAlert) => {
    if (alert.category === 'geofence') {
      return {
        color: theme.colors.primaryAccent,
        bg: theme.colors.accentSubtle,
        icon: <MapPin size={17} color={theme.colors.primaryAccent} />,
        tag: isFa ? 'مکان' : 'Place',
      };
    }
    if (alert.category === 'safety' || alert.category === 'check_in') {
      return {
        color: theme.colors.partnerWarmth,
        bg: theme.colors.partnerWarmthSubtle,
        icon: <HeartHandshake size={17} color={theme.colors.partnerWarmth} />,
        tag: isFa ? 'ایمنی' : 'Check-in',
      };
    }
    if (alert.category === 'battery') {
      return {
        color: theme.colors.warning,
        bg: theme.colors.warningSubtle,
        icon: <BatteryWarning size={17} color={theme.colors.warning} />,
        tag: isFa ? 'باتری' : 'Battery',
      };
    }
    return {
      color: theme.colors.secondaryAccent,
      bg: theme.colors.secondaryAccentSubtle,
      icon:
        alert.severity === 'warning' ? (
          <ShieldAlert size={17} color={theme.colors.warning} />
        ) : (
          <Bell size={17} color={theme.colors.secondaryAccent} />
        ),
      tag: isFa ? 'وضعیت' : 'Status',
    };
  };

  const renderAlertCard = (alert: PairAlert) => {
    const vis = visualForAlert(alert);
    const title = localizeSystemEventText(alert.title, language);
    const description = localizeSystemEventText(alert.description, language);
    const unread = !alert.isRead;
    return (
      <SnappyPressable
        key={alert.id}
        onPress={() => markAlertRead(alert.id)}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${unread ? 'Unread.' : 'Read.'}`}
        style={[
          styles.alertCard,
          isFa && { flexDirection: 'row-reverse' },
          {
            backgroundColor: unread ? theme.colors.elevatedSurface : theme.colors.surface,
            borderColor: unread ? vis.color : theme.colors.border,
            opacity: unread ? 1 : 0.78,
          },
        ]}
      >
        <View style={[styles.iconWell, { backgroundColor: vis.bg }]}>{vis.icon}</View>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={[styles.cardTopRow, isFa && { flexDirection: 'row-reverse' }]}>
            <View style={[styles.titleCluster, isFa && { flexDirection: 'row-reverse' }]}>
              {unread ? (
                <View style={[styles.unreadDot, { backgroundColor: vis.color }]} />
              ) : null}
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 14.5,
                  flexShrink: 1,
                  fontFamily: fontForLang(language, unread ? 'bold' : 'medium'),
                  textAlign: isFa ? 'right' : 'left',
                }}
              >
                {title}
              </Text>
            </View>
            <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
              {formatRelativeTime(alert.timestamp, nowMs, language)}
            </Text>
          </View>

          {description ? (
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12.5,
                lineHeight: 18,
                textAlign: isFa ? 'right' : 'left',
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {description}
            </Text>
          ) : null}

          <View style={[styles.cardMetaRow, isFa && { flexDirection: 'row-reverse' }]}>
            <View style={[styles.tagPill, { backgroundColor: vis.bg }]}>
              <Text style={{ color: vis.color, fontSize: 10.5, fontWeight: '700' }}>
                {vis.tag}
              </Text>
            </View>
            {unread ? (
              <Text style={{ color: theme.colors.muted, fontSize: 10.5 }}>
                {isFa ? 'برای خواندن ضربه بزنید' : 'Tap to mark read'}
              </Text>
            ) : null}
          </View>
        </View>
      </SnappyPressable>
    );
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      {/* Header */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => router.back()}
          style={[
            styles.backBtn,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          <ArrowLeft size={18} color={theme.colors.primaryText} />
        </SnappyPressable>
        <View style={{ flex: 1 }}>
          <View style={[styles.titleRow, isFa && { flexDirection: 'row-reverse' }]}>
            <Text
              style={[
                styles.title,
                {
                  color: theme.colors.primaryText,
                  fontFamily: fontForLang(language, 'bold'),
                },
              ]}
            >
              {t.alerts.title}
            </Text>
            {unreadCount > 0 ? (
              <View style={[styles.unreadBadge, { backgroundColor: theme.colors.accentSubtle }]}>
                <Text style={{ color: theme.colors.primaryAccent, fontSize: 11, fontWeight: '700' }}>
                  {isFa ? `${unreadCount} جدید` : `${unreadCount} new`}
                </Text>
              </View>
            ) : null}
          </View>
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 12,
              textAlign: isFa ? 'right' : 'left',
              fontFamily: fontForLang(language, 'regular'),
            }}
          >
            {t.alerts.subtitle}
          </Text>
        </View>

        {unreadCount > 0 ? (
          <SnappyPressable
            onPress={markAllAlertsRead}
            style={[
              styles.markAllBtn,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.primaryAccent,
              },
            ]}
          >
            <CheckCheck size={15} color={theme.colors.primaryAccent} />
            <Text
              style={{
                color: theme.colors.primaryAccent,
                fontSize: 11.5,
                fontFamily: fontForLang(language, 'bold'),
              }}
            >
              {isFa ? 'همه' : 'All'}
            </Text>
          </SnappyPressable>
        ) : null}
      </View>

      {/* Filter Pills with Counts */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={[styles.filterRow, isFa && { flexDirection: 'row-reverse' }]}
      >
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <Pressable
              key={f.key}
              onPress={() => setFilter(f.key)}
              style={[
                styles.filterChip,
                {
                  backgroundColor: active ? theme.colors.primaryAccent : theme.colors.surface,
                  borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                },
              ]}
            >
              <Text
                style={{
                  color: active ? '#13111C' : theme.colors.primaryText,
                  fontSize: 12,
                  fontFamily: fontForLang(language, 'semibold'),
                }}
              >
                {f.label}
              </Text>
              {f.count > 0 ? (
                <View
                  style={[
                    styles.chipCount,
                    {
                      backgroundColor: active
                        ? 'rgba(19, 17, 28, 0.16)'
                        : theme.colors.elevatedSurface,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#13111C' : theme.colors.secondaryText,
                      fontSize: 10.5,
                      fontWeight: '700',
                    }}
                  >
                    {f.count}
                  </Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Interactive Safety Check-in Request (preserved intact) */}
        {safetyRequestPending ? (
          <SurfaceCard elevated>
            <View style={[styles.safetyTop, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.iconWell, { backgroundColor: theme.colors.champagneSubtle }]}>
                <ShieldCheck size={20} color={theme.colors.champagne} />
              </View>
              <View style={{ flex: 1, gap: 3 }}>
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 15,
                    fontFamily: fontForLang(language, 'bold'),
                    textAlign: isFa ? 'right' : 'left',
                  }}
                >
                  {t.alerts.safetyTitle}
                </Text>
                <Text
                  style={{
                    color: theme.colors.secondaryText,
                    fontSize: 12.5,
                    lineHeight: 18,
                    textAlign: isFa ? 'right' : 'left',
                  }}
                >
                  {t.alerts.safetyPrompt}{' '}
                  {isFa
                    ? '(عدم پاسخ به معنای وضعیت اضطراری نیست.)'
                    : '(A missed check-in is not proof of an emergency.)'}
                </Text>
              </View>
            </View>
            <View style={[styles.safetyActions, isFa && { flexDirection: 'row-reverse' }]}>
              <SnappyPressable
                onPress={acceptSafetyRequest}
                style={[styles.acceptBtn, { backgroundColor: theme.colors.primaryAccent }]}
              >
                <Check size={14} color="#13111C" />
                <Text style={{ color: '#13111C', fontSize: 13, fontWeight: '700' }}>
                  {t.alerts.acceptSafe}
                </Text>
              </SnappyPressable>
              <SnappyPressable
                onPress={snoozeSafetyRequest}
                style={[
                  styles.snoozeBtn,
                  {
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <Clock size={13} color={theme.colors.secondaryText} />
                <Text style={{ color: theme.colors.secondaryText, fontSize: 12, fontWeight: '600' }}>
                  {t.alerts.snooze}
                </Text>
              </SnappyPressable>
            </View>
          </SurfaceCard>
        ) : null}

        {sections.length === 0 ? (
          <View
            style={[
              styles.emptyCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <View style={[styles.emptyIconWell, { backgroundColor: theme.colors.elevatedSurface }]}>
              <BellOff size={24} color={theme.colors.muted} />
            </View>
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 15.5,
                fontFamily: fontForLang(language, 'bold'),
              }}
            >
              {isFa ? 'همه چیز به‌روز است' : 'All caught up'}
            </Text>
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12.5,
                textAlign: 'center',
                maxWidth: 260,
                lineHeight: 19,
              }}
            >
              {filter === 'all'
                ? isFa
                  ? 'اعلان‌های ورود، خروج، ایمنی و باتری اینجا نمایش داده می‌شوند.'
                  : 'Place arrivals, departures, safety check-ins, and battery updates will appear here.'
                : t.alerts.empty}
            </Text>
          </View>
        ) : (
          sections.map((sec) => (
            <View key={sec.key} style={styles.sectionBlock}>
              <Text
                style={[
                  styles.sectionTitle,
                  {
                    color: theme.colors.muted,
                    textAlign: isFa ? 'right' : 'left',
                    fontFamily: fontForLang(language, 'bold'),
                  },
                ]}
              >
                {sec.label}
              </Text>
              {sec.items.map(renderAlertCard)}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 22, lineHeight: 28 },
  unreadBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  markAllBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 12,
    borderWidth: 1,
  },
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    gap: 8,
    paddingBottom: 10,
  },
  filterChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  chipCount: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 999,
  },
  scrollContent: {
    padding: 16,
    gap: 14,
    paddingBottom: 110,
  },
  sectionBlock: { gap: 9 },
  sectionTitle: {
    fontSize: 11.5,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    paddingHorizontal: 4,
  },
  alertCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    padding: 13,
    borderRadius: 18,
    borderWidth: 1,
  },
  iconWell: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  titleCluster: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flex: 1,
  },
  unreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  cardMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
  },
  safetyTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  safetyActions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  acceptBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 15,
    paddingVertical: 9,
    borderRadius: 999,
  },
  snoozeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 999,
    borderWidth: 1,
  },
  emptyCard: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 24,
    borderRadius: 22,
    borderWidth: 1,
    gap: 10,
  },
  emptyIconWell: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
