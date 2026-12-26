import React, { useMemo, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import {
  ArrowLeft,
  Check,
  Coffee,
  Moon,
  Plus,
  Sparkles,
  Sun,
  X,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { formatDurationMinutes, formatLocalDateKey } from '../../src/utils/format';
import { fontForLang } from '../../src/i18n/translations';
import { SleepSessionRecord } from '../../src/types/domain';
import {
  AnalyzedBout,
  analyzeSleepNights,
  averageDuration,
  get24hBarSegments,
  parseHHmmToMinutes,
} from '../../src/features/device-status/sleepAnalytics';

const SLEEP_GOAL_MIN = 480; // 8h ring target

function SleepArcRing({
  progress,
  accent,
  trackColor,
  isSleeping,
  size = 76,
}: {
  progress: number;
  accent: string;
  trackColor: string;
  isSleeping: boolean;
  size?: number;
}) {
  const stroke = 6.5;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, progress));
  const dashOffset = circ * (1 - clamped);
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={trackColor}
          strokeWidth={stroke}
          fill="none"
        />
        {clamped > 0.01 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={accent}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${circ} ${circ}`}
            strokeDashoffset={dashOffset}
            rotation={-90}
            origin={`${size / 2}, ${size / 2}`}
          />
        ) : null}
      </Svg>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
          <View
            style={[
              styles.ringIconCore,
              { backgroundColor: `${accent}20` },
            ]}
          >
            {isSleeping ? (
              <Moon size={20} color={accent} />
            ) : (
              <Sun size={19} color={accent} />
            )}
          </View>
        </View>
      </View>
    </View>
  );
}

function HeroSleepCard({
  name,
  accent,
  bout,
  isSleepingLive,
  isFa,
  surfaceBg,
  borderColor,
  textPrimary,
  textSecondary,
  textMuted,
  trackColor,
}: {
  name: string;
  accent: string;
  bout: AnalyzedBout | null;
  isSleepingLive: boolean;
  isFa: boolean;
  surfaceBg: string;
  borderColor: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  trackColor: string;
}) {
  const durationMin = bout?.durationMinutes ?? 0;
  const progress = durationMin > 0 ? durationMin / SLEEP_GOAL_MIN : 0;
  const isResting = isSleepingLive || Boolean(bout?.isOngoing);
  const badgeText = isResting
    ? isFa
      ? 'استراحت · تخمین'
      : 'Resting · Est.'
    : bout
      ? bout.source === 'manual'
        ? isFa
          ? 'ثبت دستی'
          : 'Logged'
        : isFa
          ? 'بیدار'
          : 'Awake'
      : isFa
        ? 'بدون داده'
        : 'No data';

  const windowText = bout
    ? `${bout.startHHmm} → ${bout.isOngoing ? (isFa ? 'اکنون' : 'Now') : bout.wakeHHmm || '—'}`
    : isFa
      ? 'هنوز ثبت نشده'
      : 'Not recorded yet';

  return (
    <View style={[styles.heroCard, { backgroundColor: surfaceBg, borderColor }]}>
      <View style={[styles.heroCardTop, isFa && { flexDirection: 'row-reverse' }]}>
        <View style={[styles.colorDot, { backgroundColor: accent }]} />
        <Text
          numberOfLines={1}
          style={{
            color: textPrimary,
            fontSize: 13.5,
            fontWeight: '700',
            flex: 1,
            textAlign: isFa ? 'right' : 'left',
          }}
        >
          {name}
        </Text>
      </View>

      <View style={{ alignItems: 'center', marginTop: 10 }}>
        <SleepArcRing
          progress={progress}
          accent={accent}
          trackColor={trackColor}
          isSleeping={isResting || Boolean(bout)}
        />
        <Text style={{ color: textPrimary, fontSize: 22, fontWeight: '800', marginTop: 10 }}>
          {bout ? formatDurationMinutes(bout.durationMinutes, isFa ? 'fa' : 'en') : '—'}
        </Text>
        <Text style={{ color: textSecondary, fontSize: 11.5, marginTop: 2 }}>
          {windowText}
        </Text>
        <View
          style={[
            styles.statusBadge,
            {
              backgroundColor: isResting ? `${accent}26` : 'rgba(255,255,255,0.06)',
              borderColor: isResting ? `${accent}55` : borderColor,
            },
          ]}
        >
          <Text
            style={{
              color: isResting ? accent : textMuted,
              fontSize: 10.5,
              fontWeight: '700',
            }}
          >
            {badgeText}
          </Text>
        </View>
      </View>
    </View>
  );
}

function buildManualTimestamps(dateKey: string, startHHmm: string, wakeHHmm: string) {
  const sMin = parseHHmmToMinutes(startHHmm);
  const wMin = parseHHmmToMinutes(wakeHHmm);
  if (sMin === null || wMin === null) return null;
  const [y, m, d] = dateKey.split('-').map((n) => parseInt(n, 10));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;

  const wakeDate = new Date(y, m - 1, d, Math.floor(wMin / 60), wMin % 60, 0, 0);
  const startDate = new Date(y, m - 1, d, Math.floor(sMin / 60), sMin % 60, 0, 0);
  // If start time is later than wake time (e.g. 23:30 -> 07:30), start was the previous day.
  if (startDate.getTime() >= wakeDate.getTime()) {
    startDate.setDate(startDate.getDate() - 1);
  }
  const durationMinutes = Math.round((wakeDate.getTime() - startDate.getTime()) / 60_000);
  if (durationMinutes < 15 || durationMinutes > 18 * 60) return null;
  return {
    sleepStartAt: startDate.toISOString(),
    wakeAt: wakeDate.toISOString(),
    durationMinutes,
  };
}

export default function SleepTabScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { theme } = useTheme();
  const partner = useAppStore((s) => s.partner);
  const isPaired = useAppStore((s) => s.isPaired);
  const authUserId = useAppStore((s) => s.authUserId);
  const selfProfile = useAppStore((s) => s.selfProfile);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const sleepSessions = useAppStore((s) => s.sleepSessions);
  const logSleepSession = useAppStore((s) => s.logSleepSession);
  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';

  const [logModalOpen, setLogModalOpen] = useState(false);
  const [logStart, setLogStart] = useState('23:30');
  const [logWake, setLogWake] = useState('07:30');
  const [logDateKey, setLogDateKey] = useState(formatLocalDateKey());
  const [logError, setLogError] = useState<string | null>(null);
  const [logSaving, setLogSaving] = useState(false);

  const combinedSessions = useMemo<SleepSessionRecord[]>(() => {
    const todayKey = formatLocalDateKey();
    const list = [...sleepSessions];
    const hasOngoingSelf = list.some((s) => s.dateKey === todayKey && s.userId === authUserId && s.isOngoing);
    const hasOngoingPartner = list.some((s) => s.dateKey === todayKey && s.userId !== authUserId && s.isOngoing);

    const makeLive = (id: string, userId: string, startedIso?: string): SleepSessionRecord | null => {
      const ms = startedIso ? Date.parse(startedIso) : NaN;
      if (!Number.isFinite(ms) || ms <= 0) return null;
      const dt = new Date(ms);
      const hh = String(dt.getHours()).padStart(2, '0');
      const mm = String(dt.getMinutes()).padStart(2, '0');
      return {
        id,
        userId,
        dateKey: todayKey,
        sleepStart: `${hh}:${mm}`,
        wakeTime: '',
        sleepStartAt: dt.toISOString(),
        durationMinutes: Math.max(0, Math.round((Date.now() - ms) / 60_000)),
        isOngoing: true,
        confidenceNote: 'Estimated from continuous screen-off stillness',
        updatedAt: new Date().toISOString(),
      };
    };

    if (trackingEnv?.isLikelySleeping && authUserId && !hasOngoingSelf) {
      const live = makeLive(`live-self-${todayKey}`, authUserId, trackingEnv.sleepStartedAt);
      if (live) list.push(live);
    }
    if (isPaired && partner.isLikelySleeping && !hasOngoingPartner) {
      const live = makeLive(`live-partner-${todayKey}`, partner.id, partner.sleepStartedAt);
      if (live) list.push(live);
    }
    return list;
  }, [sleepSessions, trackingEnv, partner, authUserId, isPaired]);

  const nights = useMemo(
    () => analyzeSleepNights(combinedSessions, authUserId),
    [combinedSessions, authUserId],
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const night =
    (selectedKey ? nights.find((n) => n.dateKey === selectedKey) : undefined) ??
    nights[nights.length - 1] ??
    null;

  const avgSelf = useMemo(() => averageDuration(nights.map((n) => n.selfMain)), [nights]);
  const avgPartner = useMemo(() => averageDuration(nights.map((n) => n.partnerMain)), [nights]);

  const maxChartMin = useMemo(() => {
    let max = 480;
    for (const n of nights.slice(-7)) {
      max = Math.max(max, n.selfMain?.durationMinutes ?? 0, n.partnerMain?.durationMinutes ?? 0);
    }
    return max;
  }, [nights]);

  const selfSegs = useMemo(() => get24hBarSegments(night?.selfMain ?? null), [night?.selfMain]);
  const partnerSegs = useMemo(() => get24hBarSegments(night?.partnerMain ?? null), [night?.partnerMain]);
  const napSegs = useMemo(() => {
    if (!night) return [];
    return night.naps.flatMap((nap) =>
      get24hBarSegments(nap).map((seg) => ({
        ...seg,
        nap,
        isSelf: Boolean(authUserId && nap.userId === authUserId),
      })),
    );
  }, [night, authUserId]);

  const formatPillDay = (dateKey: string) => {
    const todayKey = formatLocalDateKey();
    if (dateKey === todayKey) return isFa ? 'امروز' : 'Today';
    const d = new Date(`${dateKey}T12:00:00`);
    if (Number.isNaN(d.getTime())) return dateKey;
    return d.toLocaleDateString(isFa ? 'fa-IR' : 'en-US', {
      month: 'short',
      day: 'numeric',
    });
  };

  const allDayBouts = useMemo(() => {
    if (!night) return [];
    return [...night.selfBouts, ...night.partnerBouts].sort(
      (a, b) => (b.startMs ?? 0) - (a.startMs ?? 0),
    );
  }, [night]);

  const handleSaveManualLog = async () => {
    setLogError(null);
    const built = buildManualTimestamps(logDateKey.trim(), logStart.trim(), logWake.trim());
    if (!built) {
      setLogError(
        isFa
          ? 'فرمت ساعت باید HH:mm باشد (مثلاً 23:30 تا 07:30) و مدت بین ۱۵ دقیقه تا ۱۸ ساعت.'
          : 'Use HH:mm format (e.g. 23:30 to 07:30) with duration between 15m and 18h.',
      );
      return;
    }
    setLogSaving(true);
    const ok = await logSleepSession({
      dateKey: logDateKey.trim(),
      sleepStart: logStart.trim(),
      wakeTime: logWake.trim(),
      sleepStartAt: built.sleepStartAt,
      wakeAt: built.wakeAt,
      durationMinutes: built.durationMinutes,
      confidenceNote: 'Manually logged by user',
    });
    setLogSaving(false);
    if (ok) {
      setSelectedKey(logDateKey.trim());
      setLogModalOpen(false);
    } else {
      setLogError(isFa ? 'ذخیره انجام نشد. اینترنت را بررسی کنید.' : 'Could not save session. Check connection.');
    }
  };

  const selfAccent = theme.colors.secondaryAccent; // Soft sky blue
  const partnerAccent = theme.colors.primaryAccent; // Dusty rose
  const overlapGold = theme.colors.champagne; // Warm champagne gold

  const hasOverlap = Boolean(night && night.overlapMinutes >= 5);

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      {/* Header matching Nano Banana redesign */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/(tabs)/hub'))}
          style={[
            styles.backBtn,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
          accessibilityLabel={isFa ? 'بازگشت' : 'Back'}
        >
          <ArrowLeft size={18} color={theme.colors.primaryText} />
        </SnappyPressable>

        <View style={{ flex: 1 }}>
          <Text style={{ color: theme.colors.muted, fontSize: 10.5, fontWeight: '600', textAlign: isFa ? 'right' : 'left' }}>
            {isFa ? 'کنارت' : 'Beside'}
          </Text>
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          >
            {isFa ? 'خواب و استراحت' : 'Sleep & Rest'}
          </Text>
        </View>

        <SnappyPressable
          onPress={() => {
            setLogDateKey(night?.dateKey ?? formatLocalDateKey());
            setLogError(null);
            setLogModalOpen(true);
          }}
          style={[
            styles.logBtn,
            {
              backgroundColor: theme.colors.surface,
              borderColor: theme.colors.border,
            },
          ]}
        >
          <Plus size={14} color={theme.colors.primaryText} />
          <Text style={{ color: theme.colors.primaryText, fontSize: 12.5, fontWeight: '700' }}>
            {isFa ? 'ثبت' : 'Log'}
          </Text>
        </SnappyPressable>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Two Side-by-Side Hero Arc Cards */}
        <View style={styles.pairRow}>
          <HeroSleepCard
            name={selfProfile.name || (isFa ? 'شما' : 'You')}
            accent={selfAccent}
            bout={night?.selfMain ?? null}
            isSleepingLive={Boolean(trackingEnv?.isLikelySleeping)}
            isFa={isFa}
            surfaceBg={theme.colors.surface}
            borderColor={theme.colors.border}
            textPrimary={theme.colors.primaryText}
            textSecondary={theme.colors.secondaryText}
            textMuted={theme.colors.muted}
            trackColor="rgba(255,255,255,0.08)"
          />
          <HeroSleepCard
            name={isPaired ? partner.name : isFa ? 'همسفر' : 'Partner'}
            accent={partnerAccent}
            bout={night?.partnerMain ?? null}
            isSleepingLive={Boolean(isPaired && partner.isLikelySleeping)}
            isFa={isFa}
            surfaceBg={theme.colors.surface}
            borderColor={theme.colors.border}
            textPrimary={theme.colors.primaryText}
            textSecondary={theme.colors.secondaryText}
            textMuted={theme.colors.muted}
            trackColor="rgba(255,255,255,0.08)"
          />
        </View>

        {/* Day Selector Pills */}
        {nights.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 7, paddingVertical: 2 }}
          >
            {[...nights].reverse().map((n) => {
              const active = n.dateKey === night?.dateKey;
              return (
                <Pressable
                  key={n.dateKey}
                  onPress={() => setSelectedKey(n.dateKey)}
                  style={[
                    styles.dayPill,
                    {
                      backgroundColor: active ? partnerAccent : theme.colors.surface,
                      borderColor: active ? partnerAccent : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#13111C' : theme.colors.secondaryText,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {formatPillDay(n.dateKey)}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {!night ? (
          <View
            style={[
              styles.sectionCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                alignItems: 'center',
                paddingVertical: 28,
                gap: 10,
              },
            ]}
          >
            <View style={[styles.emptyIcon, { backgroundColor: `${partnerAccent}20` }]}>
              <Moon size={26} color={partnerAccent} />
            </View>
            <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontFamily: fontForLang(language, 'bold') }}>
              {isFa ? 'هنوز استراحتی ثبت نشده' : 'No sleep sessions yet'}
            </Text>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12.5, textAlign: 'center', maxWidth: 270, lineHeight: 19 }}>
              {isFa
                ? 'استراحت‌های طولانی روزانه یا شبانه به‌صورت خودکار ثبت می‌شوند، یا می‌توانید با دکمه «ثبت» ساعت خواب را دستی اضافه کنید.'
                : 'Long daytime or overnight rest is detected automatically, or tap + Log to add a session manually.'}
            </Text>
          </View>
        ) : (
          <>
            {/* 24h Rhythm Dual-Track Timeline */}
            <View style={[styles.sectionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
              <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 14.5, fontFamily: fontForLang(language, 'bold'), flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                  {isFa ? 'ریتم ۲۴ ساعته' : '24h Rhythm'}
                </Text>
                <View style={[styles.apiChip, { backgroundColor: 'rgba(255,255,255,0.06)', borderColor: theme.colors.border }]}>
                  <Sparkles size={10} color={theme.colors.muted} />
                  <Text style={{ color: theme.colors.muted, fontSize: 10, fontWeight: '600' }}>
                    {isFa ? 'Android Sleep API · تخمین' : 'Android Sleep API · Est.'}
                  </Text>
                </View>
              </View>

              {hasOverlap ? (
                <View style={[styles.overlapBanner, { backgroundColor: `${overlapGold}24`, borderColor: `${overlapGold}66` }]}>
                  <Text style={{ color: overlapGold, fontSize: 11, fontWeight: '800' }}>
                    {isFa
                      ? `هم‌زمانی استراحت: ${formatDurationMinutes(night.overlapMinutes, 'fa')}`
                      : `Overlap · ${formatDurationMinutes(night.overlapMinutes, 'en')}`}
                  </Text>
                </View>
              ) : null}

              {/* Self track */}
              <View style={styles.trackRow}>
                <View style={styles.trackLabelWrap}>
                  <View style={[styles.miniDot, { backgroundColor: selfAccent }]} />
                  <Text numberOfLines={1} style={[styles.trackLabel, { color: theme.colors.secondaryText }]}>
                    {selfProfile.name || (isFa ? 'شما' : 'You')}
                  </Text>
                </View>
                <View style={[styles.trackRail, { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
                  {selfSegs.map((seg, i) => (
                    <View
                      key={`s-${i}`}
                      style={[
                        styles.trackBar,
                        {
                          left: `${seg.startPct}%`,
                          width: `${seg.widthPct}%`,
                          backgroundColor: selfAccent,
                        },
                      ]}
                    />
                  ))}
                  {napSegs
                    .filter((n) => n.isSelf)
                    .map((seg, i) => (
                      <View
                        key={`sn-${i}`}
                        style={[
                          styles.trackBar,
                          {
                            left: `${seg.startPct}%`,
                            width: `${seg.widthPct}%`,
                            backgroundColor: `${selfAccent}AA`,
                          },
                        ]}
                      />
                    ))}
                </View>
              </View>

              {/* Partner track */}
              <View style={styles.trackRow}>
                <View style={styles.trackLabelWrap}>
                  <View style={[styles.miniDot, { backgroundColor: partnerAccent }]} />
                  <Text numberOfLines={1} style={[styles.trackLabel, { color: theme.colors.secondaryText }]}>
                    {isPaired ? partner.name : isFa ? 'همسفر' : 'Partner'}
                  </Text>
                </View>
                <View style={[styles.trackRail, { backgroundColor: 'rgba(255,255,255,0.06)' }]}>
                  {partnerSegs.map((seg, i) => (
                    <View
                      key={`p-${i}`}
                      style={[
                        styles.trackBar,
                        {
                          left: `${seg.startPct}%`,
                          width: `${seg.widthPct}%`,
                          backgroundColor: partnerAccent,
                        },
                      ]}
                    />
                  ))}
                  {napSegs
                    .filter((n) => !n.isSelf)
                    .map((seg, i) => (
                      <View
                        key={`pn-${i}`}
                        style={[
                          styles.trackBar,
                          {
                            left: `${seg.startPct}%`,
                            width: `${seg.widthPct}%`,
                            backgroundColor: `${partnerAccent}AA`,
                          },
                        ]}
                      />
                    ))}
                </View>
              </View>

              <View style={styles.axisRow}>
                {['00', '06', '12', '18', '24'].map((tick) => (
                  <Text key={tick} style={{ color: theme.colors.muted, fontSize: 10.5, fontWeight: '600' }}>
                    {tick}
                  </Text>
                ))}
              </View>
            </View>

            {/* 7-Day Rhythm Capsule Bar Chart */}
            <View style={[styles.sectionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
              <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 14.5, fontFamily: fontForLang(language, 'bold'), flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                  {isFa ? 'روند ۷ روز اخیر' : '7-Day Rhythm'}
                </Text>
                <View style={styles.avgLegend}>
                  <View style={styles.legendItem}>
                    <View style={[styles.miniDot, { backgroundColor: selfAccent }]} />
                    <Text style={{ color: theme.colors.secondaryText, fontSize: 11, fontWeight: '600' }}>
                      {avgSelf ? formatDurationMinutes(avgSelf, isFa ? 'fa' : 'en') : '—'}
                    </Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.miniDot, { backgroundColor: partnerAccent }]} />
                    <Text style={{ color: theme.colors.secondaryText, fontSize: 11, fontWeight: '600' }}>
                      {avgPartner ? formatDurationMinutes(avgPartner, isFa ? 'fa' : 'en') : '—'}
                    </Text>
                  </View>
                </View>
              </View>

              <View style={styles.barsRow}>
                {nights.slice(-7).map((n) => {
                  const active = n.dateKey === night.dateKey;
                  const sH = n.selfMain
                    ? Math.max(12, Math.round((n.selfMain.durationMinutes / maxChartMin) * 78))
                    : 6;
                  const pH = n.partnerMain
                    ? Math.max(12, Math.round((n.partnerMain.durationMinutes / maxChartMin) * 78))
                    : 6;
                  const d = new Date(`${n.dateKey}T12:00:00`);
                  const lbl = Number.isNaN(d.getTime())
                    ? n.dateKey.slice(-2)
                    : d.toLocaleDateString('en-US', { weekday: 'narrow' });
                  return (
                    <SnappyPressable
                      key={n.dateKey}
                      onPress={() => setSelectedKey(n.dateKey)}
                      style={[
                        styles.barCol,
                        active && { backgroundColor: `${partnerAccent}1E`, borderRadius: 12 },
                      ]}
                    >
                      <View style={styles.barPair}>
                        <View
                          style={[
                            styles.capsuleBar,
                            {
                              height: sH,
                              backgroundColor: n.selfMain ? selfAccent : 'rgba(255,255,255,0.12)',
                            },
                          ]}
                        />
                        <View
                          style={[
                            styles.capsuleBar,
                            {
                              height: pH,
                              backgroundColor: n.partnerMain ? partnerAccent : 'rgba(255,255,255,0.12)',
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={{
                          color: active ? theme.colors.primaryText : theme.colors.muted,
                          fontSize: 11,
                          fontWeight: active ? '800' : '600',
                        }}
                      >
                        {lbl}
                      </Text>
                    </SnappyPressable>
                  );
                })}
              </View>
            </View>

            {/* Sessions & Naps List */}
            {allDayBouts.length > 0 ? (
              <View style={[styles.sectionCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
                <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 14.5, fontFamily: fontForLang(language, 'bold'), flex: 1, textAlign: isFa ? 'right' : 'left' }}>
                    {isFa ? 'خواب و چرت‌ها' : 'Sessions & Naps'}
                  </Text>
                  <Text style={{ color: theme.colors.muted, fontSize: 11.5, fontWeight: '600' }}>
                    {formatPillDay(night.dateKey)}
                  </Text>
                </View>

                {allDayBouts.map((b, idx) => {
                  const isSelf = Boolean(authUserId && b.userId === authUserId);
                  const accent = isSelf ? selfAccent : partnerAccent;
                  const who = isSelf ? selfProfile.name || (isFa ? 'شما' : 'You') : partner.name;
                  const kindLabel = b.isNap
                    ? isFa
                      ? 'چرت کوتاه'
                      : 'Nap'
                    : b.isDaytimeSleep
                      ? isFa
                        ? 'استراحت اصلی'
                        : 'Main Rest'
                      : isFa
                        ? 'خواب شبانه'
                        : 'Night Sleep';
                  const srcLabel =
                    b.source === 'manual'
                      ? isFa
                        ? 'ثبت دستی'
                        : 'Manual'
                      : b.source === 'sleep_api'
                        ? 'Sleep API'
                        : isFa
                          ? 'تخمین گوشی'
                          : 'Est.';
                  return (
                    <View
                      key={b.id}
                      style={[
                        styles.sessionRow,
                        idx > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: theme.colors.border },
                        isFa && { flexDirection: 'row-reverse' },
                      ]}
                    >
                      <View style={[styles.sessionIcon, { backgroundColor: `${accent}22` }]}>
                        {b.isNap ? (
                          <Coffee size={15} color={accent} />
                        ) : (
                          <Moon size={15} color={accent} />
                        )}
                      </View>
                      <View style={{ flex: 1, gap: 2 }}>
                        <Text
                          style={{
                            color: theme.colors.primaryText,
                            fontSize: 13.5,
                            fontWeight: '700',
                            textAlign: isFa ? 'right' : 'left',
                          }}
                        >
                          {who} · {kindLabel}
                        </Text>
                        <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5, textAlign: isFa ? 'right' : 'left' }}>
                          {b.startHHmm} → {b.isOngoing ? (isFa ? 'اکنون' : 'Now') : b.wakeHHmm || '—'} · {srcLabel}
                        </Text>
                      </View>
                      <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, fontWeight: '800' }}>
                        {formatDurationMinutes(b.durationMinutes, isFa ? 'fa' : 'en')}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ) : null}
          </>
        )}

        <Text style={{ color: theme.colors.muted, fontSize: 11, textAlign: 'center', lineHeight: 16, paddingHorizontal: 14 }}>
          {isFa
            ? 'زمان خواب از روی خاموشی طولانی صفحه، حسگر حرکت و Android Sleep API برآورد می‌شود. اندازه‌گیری دقیق مراحل خواب نیازمند ساعت هوشمند است.'
            : 'Sleep windows are estimated from Android Sleep API and prolonged screen-off stillness. Clinical sleep staging requires a wearable.'}
        </Text>
      </ScrollView>

      {/* Manual Log Modal */}
      <Modal
        visible={logModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setLogModalOpen(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={[styles.sectionHead, { marginBottom: 4 }]}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 16, fontFamily: fontForLang(language, 'bold'), flex: 1 }}>
                {isFa ? 'ثبت زمان خواب' : 'Log Sleep Session'}
              </Text>
              <Pressable onPress={() => setLogModalOpen(false)} hitSlop={8}>
                <X size={18} color={theme.colors.secondaryText} />
              </Pressable>
            </View>
            <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
              {isFa
                ? 'ساعت شروع و بیدار شدن را با فرمت ۲۴ ساعته وارد کنید.'
                : 'Enter sleep start and wake time in 24-hour HH:mm format.'}
            </Text>

            <View style={styles.modalField}>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 12, fontWeight: '600' }}>
                {isFa ? 'تاریخ بیداری (YYYY-MM-DD)' : 'Wake date (YYYY-MM-DD)'}
              </Text>
              <TextInput
                value={logDateKey}
                onChangeText={setLogDateKey}
                placeholder="2026-12-26"
                placeholderTextColor={theme.colors.muted}
                style={[styles.modalInput, { color: theme.colors.primaryText, backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              />
            </View>

            <View style={{ flexDirection: 'row', gap: 10 }}>
              <View style={[styles.modalField, { flex: 1 }]}>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 12, fontWeight: '600' }}>
                  {isFa ? 'شروع خواب' : 'Fell asleep'}
                </Text>
                <TextInput
                  value={logStart}
                  onChangeText={setLogStart}
                  placeholder="11:00"
                  placeholderTextColor={theme.colors.muted}
                  style={[styles.modalInput, { color: theme.colors.primaryText, backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
                />
              </View>
              <View style={[styles.modalField, { flex: 1 }]}>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 12, fontWeight: '600' }}>
                  {isFa ? 'بیداری' : 'Woke up'}
                </Text>
                <TextInput
                  value={logWake}
                  onChangeText={setLogWake}
                  placeholder="22:00"
                  placeholderTextColor={theme.colors.muted}
                  style={[styles.modalInput, { color: theme.colors.primaryText, backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
                />
              </View>
            </View>

            {logError ? (
              <Text style={{ color: theme.colors.danger, fontSize: 12 }}>{logError}</Text>
            ) : null}

            <SnappyPressable
              onPress={() => { void handleSaveManualLog(); }}
              style={[styles.saveModalBtn, { backgroundColor: partnerAccent, opacity: logSaving ? 0.65 : 1 }]}
            >
              <Check size={16} color="#13111C" />
              <Text style={{ color: '#13111C', fontSize: 14, fontWeight: '800' }}>
                {logSaving ? '…' : isFa ? 'ذخیره خواب' : 'Save Sleep'}
              </Text>
            </SnappyPressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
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
    paddingBottom: 10,
  },
  title: { fontSize: 22, lineHeight: 27 },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 12,
    height: 34,
    borderRadius: 999,
    borderWidth: 1,
  },
  scrollContent: { padding: 16, gap: 13, paddingBottom: 112 },
  pairRow: { flexDirection: 'row', gap: 11 },
  heroCard: {
    flex: 1,
    borderRadius: 22,
    borderWidth: 1,
    padding: 14,
  },
  heroCardTop: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  colorDot: { width: 8, height: 8, borderRadius: 4 },
  miniDot: { width: 6, height: 6, borderRadius: 3 },
  ringIconCore: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBadge: {
    marginTop: 9,
    paddingHorizontal: 10,
    paddingVertical: 3.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  dayPill: {
    paddingHorizontal: 13,
    paddingVertical: 6.5,
    borderRadius: 999,
    borderWidth: 1,
  },
  sectionCard: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 15,
    gap: 10,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  apiChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  overlapBanner: {
    alignSelf: 'flex-start',
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 999,
    borderWidth: 1,
  },
  trackRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  trackLabelWrap: { width: 60, flexDirection: 'row', alignItems: 'center', gap: 5 },
  trackLabel: { fontSize: 11.5, fontWeight: '600', flexShrink: 1 },
  trackRail: { flex: 1, height: 14, borderRadius: 7, overflow: 'hidden', position: 'relative' },
  trackBar: { position: 'absolute', top: 0, bottom: 0, borderRadius: 7 },
  axisRow: { flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 70, marginTop: -2 },
  avgLegend: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  barsRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    height: 110,
    paddingTop: 6,
  },
  barCol: { alignItems: 'center', paddingHorizontal: 7, paddingVertical: 6, gap: 6 },
  barPair: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 82 },
  capsuleBar: { width: 8.5, borderRadius: 999 },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingVertical: 10,
  },
  sessionIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 8, 16, 0.72)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1,
    padding: 18,
    gap: 12,
  },
  modalField: { gap: 5 },
  modalInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
  },
  saveModalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
    marginTop: 4,
  },
});
