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
import { translateTogetherState } from '../../src/features/geofencing/togetherPresence';
import { getNoteColor, getNoteFont } from '../../src/features/hub/noteStyles';
import { resolveNextOccurrence } from '../../src/features/hub/countdownUtils';
import { DrawingPreview } from '../../src/features/hub/DrawingCanvas';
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
  const authUserId = useAppStore((s) => s.authUserId);
  const countdowns = useAppStore((s) => s.countdowns);
  const checklist = useAppStore((s) => s.checklist);
  const privacyMode = useAppStore((s) => s.privacyMode);
  const sharingPaused = useAppStore((s) => s.sharingPaused);
  const sleepSessions = useAppStore((s) => s.sleepSessions);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const refreshCoupleHub = useAppStore((s) => s.refreshCoupleHub);

  const [nudgeToast, setNudgeToast] = useState<string | null>(null);
  const [nudgeBusy, setNudgeBusy] = useState(false);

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

  const onNudge = async () => {
    if (nudgeBusy) return;
    if (!isPaired) {
      setNudgeToast(isFa ? 'ابتدا متصل شوید' : 'Pair first');
      setTimeout(() => setNudgeToast(null), 2200);
      return;
    }
    if (!accessToken || !serverBaseUrl) {
      setNudgeToast(isFa ? 'اتصال برقرار نیست' : 'Sign in first');
      setTimeout(() => setNudgeToast(null), 2200);
      return;
    }
    setNudgeBusy(true);
    setNudgeToast(isFa ? 'در حال ارسال…' : 'Sending…');
    try {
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
    } catch {
      setNudgeToast(isFa ? 'خطای شبکه' : 'Network error');
    } finally {
      setNudgeBusy(false);
      setTimeout(() => setNudgeToast(null), 2600);
    }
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

        {/* Prominent Sleep & Rest Quick Card */}
        <SnappyPressable
          onPress={() => router.push('/(tabs)/sleep')}
          style={[
            styles.sleepCard,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.champagne + '66',
            },
          ]}
        >
          <View style={[styles.sleepIconWrap, { backgroundColor: theme.colors.champagneSubtle }]}>
            <Moon size={22} color={theme.colors.champagne} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 15.5,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {isFa ? 'خواب و استراحت' : 'Sleep & Rest'}
            </Text>
            <Text
              numberOfLines={1}
              style={{
                color: theme.colors.secondaryText,
                fontSize: 12.5,
                textAlign: isFa ? 'right' : 'left',
              }}
            >
              {trackingEnv?.isLikelySleeping || partner.isLikelySleeping
                ? isFa
                  ? 'در حال استراحت (برآورد هوشمند)'
                  : 'Resting now · Smart Sleep API'
                : sleepSessions.length > 0
                  ? isFa
                    ? `${sleepSessions.length} رکورد ثبت‌شده (شبانه و روزانه)`
                    : `${sleepSessions.length} logs · Day & night detection`
                  : isFa
                    ? 'پایش خودکار خواب شب و چرت روزانه'
                    : 'Auto day & night rest tracking'}
            </Text>
          </View>
          <ChevronRight size={18} color={theme.colors.champagne} />
        </SnappyPressable>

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
            {stickyNote?.drawingJson ? (
              <DrawingPreview drawingJson={stickyNote.drawingJson} height={54} />
            ) : (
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
                {stickyNote?.text?.trim() || (isFa ? 'نوشتن یا نقاشی' : 'Write or draw')}
              </Text>
            )}
            <Text style={{ color: noteColor.accent, fontSize: 11, fontWeight: '800' }}>
              {stickyNote?.updatedBy && authUserId
                ? stickyNote.updatedBy === authUserId
                  ? isFa
                    ? 'یادداشت شما'
                    : 'You wrote'
                  : isFa
                    ? `از ${partner.name}`
                    : `From ${partner.name}`
                : isFa
                  ? 'یادداشت'
                  : 'Note'}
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

        {/* Privacy & Sharing row */}
        <View style={[styles.listCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
          <SnappyPressable
            onPress={() => router.push('/privacy')}
            style={[styles.listRow, isFa && { flexDirection: 'row-reverse' }]}
          >
            <View style={[styles.rowIcon, { backgroundColor: 'rgba(114,214,176,0.14)' }]}>
              <Shield size={17} color={theme.colors.success} />
            </View>
            <Text style={[styles.rowTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'semibold'), textAlign: isFa ? 'right' : 'left' }]}>
              {isFa ? 'حریم خصوصی و اشتراک' : 'Privacy & Sharing'}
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
  sleepCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 13,
    borderRadius: 22,
    borderWidth: 1.2,
    paddingHorizontal: 15,
    paddingVertical: 14,
  },
  sleepIconWrap: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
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
