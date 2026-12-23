import React, { useEffect, useMemo, useState } from 'react';
import {
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  CalendarHeart,
  CheckSquare,
  ChevronRight,
  Heart,
  Moon,
  Route,
  Send,
  Shield,
  Sparkles,
  StickyNote,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { UserAvatar } from '../../src/components/UserAvatar';
import { fontForLang } from '../../src/i18n/translations';
import { formatDurationMinutes } from '../../src/utils/format';
import { translateTogetherState } from '../../src/features/geofencing/togetherPresence';
import { getNoteColor, getNoteFont } from '../../src/features/hub/noteStyles';
import { resolveNextOccurrence } from '../../src/features/hub/countdownUtils';
import { apiSendPoke } from '../../src/services/apiClient';
import { useNow } from '../../src/hooks/useNow';

export default function HubTabScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const nowMs = useNow(60_000);

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const isPaired = useAppStore((s) => s.isPaired);
  const partner = useAppStore((s) => s.partner);
  const togetherState = useAppStore((s) => s.togetherState);
  const togetherDistanceMeters = useAppStore((s) => s.togetherDistanceMeters);
  const stickyNote = useAppStore((s) => s.stickyNote);
  const countdowns = useAppStore((s) => s.countdowns);
  const checklist = useAppStore((s) => s.checklist);
  const timelineEntries = useAppStore((s) => s.timelineEntries);
  const privacyMode = useAppStore((s) => s.privacyMode);
  const sharingPaused = useAppStore((s) => s.sharingPaused);
  const sleepSessions = useAppStore((s) => s.sleepSessions);
  const refreshCoupleHub = useAppStore((s) => s.refreshCoupleHub);

  const [nudgeToast, setNudgeToast] = useState<string | null>(null);

  useEffect(() => {
    refreshCoupleHub().catch(() => {});
  }, [refreshCoupleHub]);

  const noteFont = getNoteFont(stickyNote?.fontStyle);
  const noteColor = getNoteColor(stickyNote?.themeColor);

  const pendingTasks = useMemo(
    () => checklist.filter((i) => !i.completed).length,
    [checklist],
  );

  const nextCountdown = useMemo(() => {
    const resolved = countdowns
      .map((c) => {
        const r = resolveNextOccurrence(
          c.targetAt,
          c.repeat === 'yearly' ? 'yearly' : 'none',
          nowMs,
        );
        return r ? { ...c, resolved: r } : null;
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => a.resolved.nextMs - b.resolved.nextMs);
    return resolved.find((c) => !c.resolved.isPast) ?? resolved[0] ?? null;
  }, [countdowns, nowMs]);

  const recap = useMemo(() => {
    let trips = 0;
    let totalKm = 0;
    let movingMin = 0;
    for (const e of timelineEntries) {
      if (e.type === 'trip') {
        trips += 1;
        totalKm += e.distanceKm ?? 0;
        movingMin += e.durationMinutes;
      }
    }
    return { trips, totalKm: Number(totalKm.toFixed(1)), movingMin };
  }, [timelineEntries]);

  const onNudge = async () => {
    if (!accessToken || !serverBaseUrl) return;
    const res = await apiSendPoke(
      serverBaseUrl,
      accessToken,
      isFa ? 'به یادتم ❤️' : 'Thinking of you ❤️',
    );
    setNudgeToast(
      res.ok
        ? isFa
          ? 'ارسال شد ❤️'
          : 'Sent ❤️'
        : res.error || (isFa ? 'کمی صبر کنید' : 'Wait a moment'),
    );
    setTimeout(() => setNudgeToast(null), 2400);
  };

  const partnerMoodActive = Boolean(
    (partner.moodEmoji || partner.moodText) &&
      (!partner.moodExpiresAt || Date.parse(partner.moodExpiresAt) > nowMs),
  );

  const privacyBadge = sharingPaused
    ? isFa
      ? 'متوقف'
      : 'Paused'
    : privacyMode === 'bubble'
      ? isFa
        ? 'تقریبی'
        : 'Bubble'
      : isFa
        ? 'دقیق'
        : 'Exact';

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      {/* Minimal Header */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <Text
          style={[
            styles.title,
            {
              color: theme.colors.primaryText,
              fontFamily: fontForLang(language, 'bold'),
              flex: 1,
              textAlign: isFa ? 'right' : 'left',
            },
          ]}
        >
          {isFa ? 'با هم' : 'Hub'}
        </Text>
        <SnappyPressable
          onPress={() => router.push('/privacy')}
          style={[
            styles.iconBtn,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
          accessibilityLabel="Privacy and sharing"
        >
          <Shield
            size={18}
            color={sharingPaused ? theme.colors.warning : theme.colors.success}
          />
        </SnappyPressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Compact Hero Strip */}
        <SurfaceCard elevated>
          <View style={[styles.heroRow, isFa && { flexDirection: 'row-reverse' }]}>
            <View style={[styles.avatarRing, { borderColor: theme.colors.primaryAccent }]}>
              <UserAvatar avatarId={partner.avatarId} initials={partner.initials} size={46} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <View style={[styles.row, isFa && { flexDirection: 'row-reverse' }]}>
                <Heart size={13} color={theme.colors.primaryAccent} fill={theme.colors.primaryAccent} />
                <Text
                  numberOfLines={1}
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 15.5,
                    fontFamily: fontForLang(language, 'bold'),
                  }}
                >
                  {isPaired
                    ? translateTogetherState(togetherState, language)
                    : isFa
                      ? 'آماده اتصال'
                      : 'Ready to pair'}
                </Text>
              </View>
              <Text
                numberOfLines={1}
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12.5,
                  textAlign: isFa ? 'right' : 'left',
                }}
              >
                {togetherDistanceMeters !== null
                  ? togetherDistanceMeters < 1000
                    ? `${togetherDistanceMeters} m`
                    : `${(togetherDistanceMeters / 1000).toFixed(1)} km`
                  : isPaired
                    ? partner.name
                    : isFa
                      ? 'اتصال در تنظیمات'
                      : 'Pair in Settings'}
              </Text>
            </View>
            <SnappyPressable
              onPress={onNudge}
              style={[styles.nudgeBtn, { backgroundColor: theme.colors.primaryAccent }]}
            >
              <Send size={13} color="#13111C" />
              <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 12 }}>
                {nudgeToast ?? (isFa ? 'به یادتم' : 'Miss You')}
              </Text>
            </SnappyPressable>
          </View>
        </SurfaceCard>

        {/* Clean 2x2 Visual Grid — icon + title + one live preview value */}
        <View style={styles.grid}>
          {/* 1. Fancy Sticky Note */}
          <SnappyPressable
            onPress={() => router.push('/hub/note')}
            style={[
              styles.tile,
              {
                backgroundColor: noteColor.bg,
                borderColor: noteColor.border,
              },
            ]}
          >
            <View style={[styles.tileTop, isFa && { flexDirection: 'row-reverse' }]}>
              <StickyNote size={18} color={noteColor.accent} />
              <ChevronRight size={15} color={noteColor.accent} />
            </View>
            <Text
              numberOfLines={2}
              style={{
                color: noteColor.text,
                fontSize: 14,
                lineHeight: 19,
                fontFamily: noteFont.fontFamily,
                fontStyle: noteFont.fontStyle,
                textAlign: isFa ? 'right' : 'left',
                flex: 1,
              }}
            >
              {stickyNote?.text?.trim() || (isFa ? 'نوشتن یادداشت' : 'Write a note')}
            </Text>
            <Text style={{ color: noteColor.accent, fontSize: 11.5, fontWeight: '800' }}>
              {isFa ? 'یادداشت' : 'Note'}
            </Text>
          </SnappyPressable>

          {/* 2. Countdowns */}
          <SnappyPressable
            onPress={() => router.push('/hub/countdowns')}
            style={[
              styles.tile,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
            ]}
          >
            <View style={[styles.tileTop, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.accentSubtle }]}>
                <CalendarHeart size={18} color={theme.colors.primaryAccent} />
              </View>
              <Text style={{ color: theme.colors.primaryAccent, fontSize: 17, fontWeight: '800' }}>
                {nextCountdown ? `${nextCountdown.resolved.days}d` : '+'}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.primaryText,
                fontSize: 14.5,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {isFa ? 'روزشمار' : 'Countdowns'}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
              {nextCountdown
                ? `${nextCountdown.emoji} ${nextCountdown.title}`
                : isFa
                  ? 'افزودن مناسبت'
                  : 'Add event'}
            </Text>
          </SnappyPressable>

          {/* 3. Mood */}
          <SnappyPressable
            onPress={() => router.push('/hub/mood')}
            style={[
              styles.tile,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
            ]}
          >
            <View style={[styles.tileTop, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.champagneSubtle }]}>
                {partnerMoodActive && partner.moodEmoji ? (
                  <Text style={{ fontSize: 20 }}>{partner.moodEmoji}</Text>
                ) : (
                  <Sparkles size={18} color={theme.colors.champagne} />
                )}
              </View>
              <ChevronRight size={15} color={theme.colors.muted} />
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.primaryText,
                fontSize: 14.5,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {isFa ? 'حس‌و‌حال' : 'Mood'}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
              {partnerMoodActive
                ? partner.moodText || partner.name
                : isFa
                  ? 'انتخاب حال'
                  : 'Set mood'}
            </Text>
          </SnappyPressable>

          {/* 4. Checklist */}
          <SnappyPressable
            onPress={() => router.push('/hub/checklist')}
            style={[
              styles.tile,
              { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
            ]}
          >
            <View style={[styles.tileTop, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.tileIcon, { backgroundColor: theme.colors.secondaryAccentSubtle }]}>
                <CheckSquare size={18} color={theme.colors.secondaryAccent} />
              </View>
              <Text style={{ color: theme.colors.secondaryAccent, fontSize: 16, fontWeight: '800' }}>
                {pendingTasks}
              </Text>
            </View>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.primaryText,
                fontSize: 14.5,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {isFa ? 'چک‌لیست' : 'Checklist'}
            </Text>
            <Text numberOfLines={1} style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
              {pendingTasks > 0
                ? isFa
                  ? `${pendingTasks} باقی‌مانده`
                  : `${pendingTasks} left`
                : isFa
                  ? 'همه انجام شده'
                  : 'All done'}
            </Text>
          </SnappyPressable>
        </View>

        {/* Clean Compact Rows */}
        <View style={[styles.listCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <SnappyPressable
            onPress={() => router.push('/(tabs)/sleep')}
            style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }]}
          >
            <View style={[styles.rowIcon, { backgroundColor: theme.colors.champagneSubtle }]}>
              <Moon size={17} color={theme.colors.champagne} />
            </View>
            <Text style={[styles.rowTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold'), textAlign: isFa ? 'right' : 'left' }]}>
              {isFa ? 'خواب و ریتم' : 'Sleep & Rhythm'}
            </Text>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
              {sleepSessions.length > 0
                ? `${sleepSessions.length} ${isFa ? 'شب' : 'logs'}`
                : isFa
                  ? 'مشاهده'
                  : 'View'}
            </Text>
            <ChevronRight size={16} color={theme.colors.muted} />
          </SnappyPressable>

          <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

          <SnappyPressable
            onPress={() => router.push('/privacy')}
            style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }]}
          >
            <View style={[styles.rowIcon, { backgroundColor: 'rgba(114,214,176,0.14)' }]}>
              <Shield size={17} color={theme.colors.success} />
            </View>
            <Text style={[styles.rowTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold'), textAlign: isFa ? 'right' : 'left' }]}>
              {isFa ? 'حریم خصوصی' : 'Privacy & Sharing'}
            </Text>
            <View
              style={[
                styles.statusPill,
                {
                  backgroundColor: sharingPaused
                    ? theme.colors.warningSubtle
                    : 'rgba(114,214,176,0.14)',
                },
              ]}
            >
              <Text
                style={{
                  color: sharingPaused ? theme.colors.warning : theme.colors.success,
                  fontSize: 11,
                  fontWeight: '700',
                }}
              >
                {privacyBadge}
              </Text>
            </View>
            <ChevronRight size={16} color={theme.colors.muted} />
          </SnappyPressable>

          <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

          <SnappyPressable
            onPress={() => router.push('/(tabs)/history')}
            style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }]}
          >
            <View style={[styles.rowIcon, { backgroundColor: theme.colors.accentSubtle }]}>
              <Route size={17} color={theme.colors.primaryAccent} />
            </View>
            <Text style={[styles.rowTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold'), textAlign: isFa ? 'right' : 'left' }]}>
              {isFa ? 'خلاصه مسیرها' : 'Recap'}
            </Text>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
              {recap.trips > 0
                ? `${recap.trips} · ${recap.totalKm} km`
                : recap.movingMin > 0
                  ? formatDurationMinutes(recap.movingMin, language)
                  : '—'}
            </Text>
            <ChevronRight size={16} color={theme.colors.muted} />
          </SnappyPressable>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  title: { fontSize: 25, lineHeight: 31 },
  iconBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: { padding: 16, gap: 14, paddingBottom: 112 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  avatarRing: { padding: 2, borderRadius: 999, borderWidth: 2 },
  nudgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 14,
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 11,
  },
  tile: {
    width: '48.3%',
    minHeight: 132,
    borderRadius: 22,
    borderWidth: 1.2,
    padding: 15,
    gap: 8,
    justifyContent: 'space-between',
  },
  tileTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  tileIcon: {
    width: 38,
    height: 38,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listCard: {
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 14,
    paddingVertical: 13,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitle: {
    flex: 1,
    fontSize: 14.5,
  },
  statusPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
  },
  divider: {
    height: 1,
    marginHorizontal: 14,
  },
});
