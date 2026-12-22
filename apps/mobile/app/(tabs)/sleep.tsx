import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import {
  Clock,
  Heart,
  Moon,
  Sparkles,
  Sun,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { UserAvatar } from '../../src/components/UserAvatar';
import { formatDurationMinutes, formatLocalDateKey } from '../../src/utils/format';
import {
  fontForLang,
  getTranslations,
} from '../../src/i18n/translations';
import { SleepSessionRecord } from '../../src/types/domain';

interface PersonNightTrack {
  durationMin: number;
  durationLabel: string;
  bed: string;
  wake: string;
  isOngoing: boolean;
  startPct: number;
  widthPct: number;
}

interface RealNightComparison {
  dateKey: string;
  dayShort: string;
  dateLabel: string;
  score: number | null;
  overlapMinutes: number;
  overlapLabel: string;
  bedDeltaMin: number;
  self: PersonNightTrack | null;
  partner: PersonNightTrack | null;
}

function parseHHmmToWindowMinutes(hhmm: string): number | null {
  const parts = hhmm.split(':').map((x) => parseInt(x, 10));
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    return null;
  }
  const h = parts[0];
  const m = parts[1];
  // Window is 22:00 (0m) -> 09:00 (660m)
  if (h >= 22) return (h - 22) * 60 + m;
  if (h <= 12) return (h + 2) * 60 + m;
  return null;
}

function toTrack(rec: SleepSessionRecord | undefined, lang: 'en' | 'fa'): PersonNightTrack | null {
  if (!rec) return null;
  const rawStart = parseHHmmToWindowMinutes(rec.sleepStart);
  const startMin = rawStart === null ? 0 : Math.max(0, Math.min(600, rawStart));
  const dur = Math.max(0, rec.durationMinutes || 0);
  const startPct = rawStart === null ? 0 : Math.round((startMin / 660) * 100);
  const widthPct =
    rawStart === null || dur <= 0
      ? 0
      : Math.max(4, Math.min(100 - startPct, Math.round((dur / 660) * 100)));
  return {
    durationMin: dur,
    durationLabel: dur > 0 ? formatDurationMinutes(dur, lang) : '—',
    bed: rec.sleepStart || '—',
    wake: rec.isOngoing ? (lang === 'fa' ? 'احتمالاً در خواب' : 'Est. sleeping') : rec.wakeTime || '—',
    isOngoing: rec.isOngoing,
    startPct,
    widthPct,
  };
}

function ScoreRing({
  score,
  accent,
  trackColor,
  textColor,
}: {
  score: number | null;
  accent: string;
  trackColor: string;
  textColor: string;
}) {
  const size = 86;
  const stroke = 7;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset =
    score === null ? circ : circ * (1 - Math.min(100, Math.max(0, score)) / 100);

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
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={accent}
          strokeWidth={stroke}
          strokeDasharray={`${circ} ${circ}`}
          strokeDashoffset={offset}
          strokeLinecap="round"
          fill="none"
          rotation={-90}
          origin={`${size / 2}, ${size / 2}`}
        />
      </Svg>
      <View style={styles.ringCenter}>
        <Text style={{ color: textColor, fontSize: 22, fontWeight: '800' }}>
          {score === null ? '—' : score}
        </Text>
        <Text style={{ color: accent, fontSize: 9, fontWeight: '700' }}>
          SYNC
        </Text>
      </View>
    </View>
  );
}

export default function SleepTabScreen() {
  const insets = useSafeAreaInsets();
  const { theme } = useTheme();
  const partner = useAppStore((s) => s.partner);
  const isPaired = useAppStore((s) => s.isPaired);
  const authUserId = useAppStore((s) => s.authUserId);
  const selfProfile = useAppStore((s) => s.selfProfile);
  const trackingEnv = useAppStore((s) => s.trackingEnv);
  const sleepSessions = useAppStore((s) => s.sleepSessions);
  const language = useAppStore((s) => s.language);
  const t = getTranslations(language);
  const isRtl = language === 'fa';

  const nights = useMemo<RealNightComparison[]>(() => {
    const byDate = new Map<string, { self?: SleepSessionRecord; partner?: SleepSessionRecord }>();
    for (const s of sleepSessions) {
      const bucket = byDate.get(s.dateKey) ?? {};
      if (s.userId === authUserId) {
        bucket.self = s;
      } else {
        bucket.partner = s;
      }
      byDate.set(s.dateKey, bucket);
    }

    // Include live ongoing estimated rest if reported with a valid ISO start timestamp.
    const todayKey = formatLocalDateKey();
    const buildLiveSession = (
      id: string,
      userId: string,
      startedAtIso: string | undefined,
    ): SleepSessionRecord | null => {
      const startedMs = startedAtIso ? Date.parse(startedAtIso) : NaN;
      if (!Number.isFinite(startedMs) || startedMs <= 0) return null;
      const durMin = Math.max(0, Math.round((Date.now() - startedMs) / 60000));
      const startDt = new Date(startedMs);
      const hh = String(startDt.getHours()).padStart(2, '0');
      const mm = String(startDt.getMinutes()).padStart(2, '0');
      return {
        id,
        userId,
        dateKey: todayKey,
        sleepStart: `${hh}:${mm}`,
        wakeTime: '',
        sleepStartAt: startDt.toISOString(),
        durationMinutes: durMin,
        isOngoing: true,
        confidenceNote: 'Estimated from screen-off & stillness',
        updatedAt: new Date().toISOString(),
      };
    };

    if (partner.isLikelySleeping && !byDate.get(todayKey)?.partner) {
      const livePartner = buildLiveSession(
        `live-partner-${todayKey}`,
        partner.id,
        partner.sleepStartedAt,
      );
      if (livePartner) {
        const bucket = byDate.get(todayKey) ?? {};
        bucket.partner = livePartner;
        byDate.set(todayKey, bucket);
      }
    }
    if (trackingEnv?.isLikelySleeping && authUserId && !byDate.get(todayKey)?.self) {
      const liveSelf = buildLiveSession(
        `live-self-${todayKey}`,
        authUserId,
        trackingEnv.sleepStartedAt,
      );
      if (liveSelf) {
        const bucket = byDate.get(todayKey) ?? {};
        bucket.self = liveSelf;
        byDate.set(todayKey, bucket);
      }
    }

    const sortedKeys = Array.from(byDate.keys()).sort().slice(-7);
    return sortedKeys.map((dateKey) => {
      const entry = byDate.get(dateKey)!;
      const selfTrack = toTrack(entry.self, language);
      const partnerTrack = toTrack(entry.partner, language);
      const d = new Date(`${dateKey}T12:00:00`);
      const dayShort = d.toLocaleDateString('en-US', { weekday: 'short' });
      const dateLabel = d.toLocaleDateString(language === 'fa' ? 'fa-IR' : 'en-US', {
        month: 'short',
        day: 'numeric',
      });

      let overlapMin = 0;
      let bedDeltaMin = 0;
      let score: number | null = null;
      if (selfTrack && partnerTrack) {
        const sStart = parseHHmmToWindowMinutes(selfTrack.bed);
        const pStart = parseHHmmToWindowMinutes(partnerTrack.bed);
        if (sStart !== null && pStart !== null) {
          const sEnd = sStart + selfTrack.durationMin;
          const pEnd = pStart + partnerTrack.durationMin;
          overlapMin = Math.max(0, Math.min(sEnd, pEnd) - Math.max(sStart, pStart));
          bedDeltaMin = Math.abs(sStart - pStart);
          score = Math.max(40, Math.min(99, Math.round(60 + (overlapMin / 480) * 40 - bedDeltaMin * 0.15)));
        }
      }

      return {
        dateKey,
        dayShort,
        dateLabel,
        score,
        overlapMinutes: overlapMin,
        overlapLabel: formatDurationMinutes(overlapMin, language),
        bedDeltaMin,
        self: selfTrack,
        partner: partnerTrack,
      };
    });
  }, [sleepSessions, authUserId, partner, trackingEnv, language]);

  const [selectedDateKey, setSelectedDateKey] = useState<string | null>(null);
  const night =
    (selectedDateKey ? nights.find((n) => n.dateKey === selectedDateKey) : undefined) ??
    nights[nights.length - 1] ??
    null;
  const safeIdx = night ? nights.findIndex((n) => n.dateKey === night.dateKey) : 0;
  const hasRealSleepData = nights.length > 0;

  const partnerSleepingNow = Boolean(partner.isLikelySleeping);
  const selfSleepingNow = Boolean(trackingEnv?.isLikelySleeping);

  const overlapStart = night?.self && night?.partner
    ? Math.max(night.self.startPct, night.partner.startPct)
    : 0;
  const overlapEnd = night?.self && night?.partner
    ? Math.min(
        night.self.startPct + night.self.widthPct,
        night.partner.startPct + night.partner.widthPct,
      )
    : 0;
  const overlapWidth = Math.max(0, overlapEnd - overlapStart);

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: theme.colors.background }]}
      contentContainerStyle={{
        paddingTop: insets.top + 12,
        paddingHorizontal: 16,
        paddingBottom: 112,
        gap: 14,
      }}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={[styles.headerRow, { flexDirection: isRtl ? 'row-reverse' : 'row' }]}>
        <View style={{ flex: 1 }}>
          <Text
            style={[
              styles.title,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
                textAlign: isRtl ? 'right' : 'left',
              },
            ]}
          >
            {t.sleep.title}
          </Text>
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 12,
              textAlign: isRtl ? 'right' : 'left',
              fontFamily: fontForLang(language, 'regular'),
            }}
          >
            {isPaired && night
              ? `${selfProfile.name} & ${partner.name} • ${night.dateLabel}`
              : isRtl
                ? `${selfProfile.name} • گزارش خواب`
                : `${selfProfile.name} • Sleep Overview`}
          </Text>
        </View>
        {isPaired && night && night.self && night.partner ? (
          <View
            style={[
              styles.overlapChip,
              {
                backgroundColor: theme.colors.champagneSubtle,
                borderColor: theme.colors.champagne,
              },
            ]}
          >
            <Moon size={13} color={theme.colors.champagne} />
            <Text style={{ color: theme.colors.champagne, fontSize: 11, fontWeight: '700' }}>
              {night.overlapLabel} {t.sleep.together}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Live "Currently Sleeping" Banner */}
      {(partnerSleepingNow || selfSleepingNow) ? (
        <SurfaceCard elevated>
          <View style={{ flexDirection: isRtl ? 'row-reverse' : 'row', alignItems: 'center', gap: 12 }}>
            <Moon size={22} color={theme.colors.champagne} />
            <View style={{ flex: 1, gap: 3 }}>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 14,
                  fontWeight: '700',
                  fontFamily: fontForLang(language, 'bold'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {partnerSleepingNow
                  ? isRtl
                    ? `${partner.name} هم‌اکنون در خواب است`
                    : `${partner.name} is likely sleeping right now`
                  : isRtl
                    ? 'حالت خواب فعال تشخیص داده شد'
                    : 'Active sleep window detected'}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12,
                  fontFamily: fontForLang(language, 'regular'),
                  textAlign: isRtl ? 'right' : 'left',
                }}
              >
                {isRtl
                  ? 'بر اساس خاموش بودن مداوم صفحه گوشی و ساکن بودن دستگاه ثبت شده است.'
                  : 'Detected live from continuous phone screen-off and stationary telemetry.'}
              </Text>
            </View>
          </View>
        </SurfaceCard>
      ) : null}

      {!hasRealSleepData ? (
        <SurfaceCard elevated>
          <View style={{ alignItems: 'center', paddingVertical: 24, gap: 10 }}>
            <Moon size={30} color={theme.colors.secondaryAccent} />
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 16,
                fontWeight: '700',
                fontFamily: fontForLang(language, 'bold'),
                textAlign: 'center',
              }}
            >
              {isRtl ? 'هنوز گزارش خوابی ثبت نشده است' : 'No sleep sessions recorded yet'}
            </Text>
            <Text
              style={{
                color: theme.colors.secondaryText,
                fontSize: 13,
                fontFamily: fontForLang(language, 'regular'),
                textAlign: 'center',
                lineHeight: 20,
              }}
            >
              {isRtl
                ? 'سرویس پس‌زمینه کنارت به صورت خودکار بازه‌های خاموش بودن صفحه و استراحت شبانه را ثبت و اینجا نمایش می‌دهد.'
                : 'Beside automatically detects sleep windows in the background when either phone stays screen-off and stationary.'}
            </Text>
          </View>
        </SurfaceCard>
      ) : night ? (
        <>
          <View style={styles.daySelectorRow}>
            {nights.map((n, idx) => {
              const active = idx === safeIdx;
              return (
                <SnappyPressable
                  key={n.dateKey}
                  onPress={() => setSelectedDateKey(n.dateKey)}
                  style={[
                    styles.dayPillBtn,
                    {
                      backgroundColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.surface,
                      borderColor: active
                        ? theme.colors.primaryAccent
                        : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? '#121016' : theme.colors.secondaryText,
                      fontSize: 11,
                      fontWeight: '700',
                    }}
                  >
                    {n.dayShort}
                  </Text>
                  <Text
                    style={{
                      color: active ? '#121016' : theme.colors.primaryText,
                      fontSize: 13,
                      fontWeight: '800',
                    }}
                  >
                    {n.score === null ? '—' : n.score}
                  </Text>
                </SnappyPressable>
              );
            })}
          </View>

          <View
            style={[
              styles.heroCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.sheet,
              },
            ]}
          >
            <View style={styles.heroTopRow}>
              <ScoreRing
                score={night.score}
                accent={theme.colors.primaryAccent}
                trackColor={theme.colors.elevatedSurface}
                textColor={theme.colors.primaryText}
              />
              <View style={{ flex: 1, gap: 6 }}>
                <View style={styles.badgeRow}>
                  <Sparkles size={13} color={theme.colors.champagne} />
                  <Text style={{ color: theme.colors.champagne, fontSize: 12, fontWeight: '700' }}>
                    {night.self && night.partner
                      ? `${night.bedDeltaMin} ${t.sleep.bedtimeGap}`
                      : night.dateLabel}
                  </Text>
                </View>
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 14,
                    fontWeight: '600',
                    lineHeight: 20,
                    textAlign: isRtl ? 'right' : 'left',
                    fontFamily: fontForLang(language, 'semibold'),
                  }}
                >
                  {night.self && night.partner
                    ? isRtl
                      ? `هم‌پوشانی خواب: ${night.overlapLabel} • اختلاف ساعت خواب ${night.bedDeltaMin} دقیقه`
                      : `Shared sleep overlap: ${night.overlapLabel} • Bedtime gap ${night.bedDeltaMin}m`
                    : isRtl
                      ? 'داده خواب واقعی ثبت شده از سرویس پس‌زمینه'
                      : 'Recorded automatically from phone screen-off & stillness.'}
                </Text>
              </View>
            </View>

            <View style={styles.compareRow}>
              <View
                style={[
                  styles.personCard,
                  {
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.secondaryAccent,
                  },
                ]}
              >
                <UserAvatar avatarId={selfProfile.avatarId} size={46} />
                <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '700' }}>
                  {selfProfile.name}
                </Text>
                <Text style={{ color: theme.colors.secondaryAccent, fontSize: 18, fontWeight: '800' }}>
                  {night.self ? night.self.durationLabel : '—'}
                </Text>
                <View style={styles.timeMiniRow}>
                  <Moon size={10} color={theme.colors.secondaryText} />
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                    {night.self?.bed ?? '—'}
                  </Text>
                  <Sun size={10} color={theme.colors.champagne} />
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                    {night.self?.wake ?? '—'}
                  </Text>
                </View>
              </View>

              <View style={styles.heartBridge}>
                <Heart
                  size={18}
                  color={theme.colors.partnerWarmth}
                  fill={theme.colors.partnerWarmth}
                />
              </View>

              <View
                style={[
                  styles.personCard,
                  {
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.primaryAccent,
                  },
                ]}
              >
                <UserAvatar avatarId={partner.avatarId} size={46} />
                <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '700' }}>
                  {partner.name}
                </Text>
                <Text style={{ color: theme.colors.primaryAccent, fontSize: 18, fontWeight: '800' }}>
                  {night.partner ? night.partner.durationLabel : '—'}
                </Text>
                <View style={styles.timeMiniRow}>
                  <Moon size={10} color={theme.colors.secondaryText} />
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                    {night.partner?.bed ?? '—'}
                  </Text>
                  <Sun size={10} color={theme.colors.champagne} />
                  <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                    {night.partner?.wake ?? '—'}
                  </Text>
                </View>
              </View>
            </View>
          </View>

          <View
            style={[
              styles.timelineCard,
              {
                backgroundColor: theme.colors.surface,
                borderColor: theme.colors.border,
                borderRadius: theme.radii.card,
              },
            ]}
          >
            <View style={styles.timelineHeader}>
              <Clock size={14} color={theme.colors.secondaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontWeight: '700', flex: 1, fontFamily: fontForLang(language, 'semibold') }}>
                {t.sleep.timelineTitle}
              </Text>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 11 }}>
                22:00 → 09:00
              </Text>
            </View>

            <View style={styles.trackBlock}>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 11, fontWeight: '600' }}>
                {selfProfile.name}
              </Text>
              <View style={[styles.trackBg, { backgroundColor: theme.colors.elevatedSurface }]}>
                {night.self ? (
                  <View
                    style={[
                      styles.trackBar,
                      {
                        left: `${night.self.startPct}%`,
                        width: `${night.self.widthPct}%`,
                        backgroundColor: theme.colors.secondaryAccent,
                      },
                    ]}
                  />
                ) : null}
              </View>
            </View>

            {night.self && night.partner ? (
              <View style={styles.trackBlock}>
                <Text style={{ color: theme.colors.champagne, fontSize: 10, fontWeight: '700' }}>
                  {t.sleep.coSleepOverlap} ({night.overlapLabel})
                </Text>
                <View style={[styles.overlapBg, { backgroundColor: theme.colors.elevatedSurface }]}>
                  <View
                    style={[
                      styles.overlapFill,
                      {
                        left: `${overlapStart}%`,
                        width: `${overlapWidth}%`,
                        backgroundColor: theme.colors.champagne,
                      },
                    ]}
                  />
                </View>
              </View>
            ) : null}

            <View style={styles.trackBlock}>
              <Text style={{ color: theme.colors.secondaryText, fontSize: 11, fontWeight: '600' }}>
                {partner.name}
              </Text>
              <View style={[styles.trackBg, { backgroundColor: theme.colors.elevatedSurface }]}>
                {night.partner ? (
                  <View
                    style={[
                      styles.trackBar,
                      {
                        left: `${night.partner.startPct}%`,
                        width: `${night.partner.widthPct}%`,
                        backgroundColor: theme.colors.primaryAccent,
                      },
                    ]}
                  />
                ) : null}
              </View>
            </View>

            <View style={styles.axisLabels}>
              {['22:00', '01:00', '04:00', '07:00', '09:00'].map((lbl) => (
                <Text key={lbl} style={{ color: theme.colors.muted, fontSize: 10 }}>
                  {lbl}
                </Text>
              ))}
            </View>
          </View>

          <Text style={{ color: theme.colors.muted, fontSize: 11, textAlign: 'center', paddingHorizontal: 8, fontFamily: fontForLang(language, 'regular') }}>
            {t.sleep.disclaimer}
          </Text>
        </>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 22, fontWeight: '700' },
  overlapChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  daySelectorRow: { flexDirection: 'row', gap: 8 },
  dayPillBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 1,
    gap: 2,
  },
  heroCard: { borderWidth: 1, padding: 16, gap: 16 },
  heroTopRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  ringCenter: { position: 'absolute', alignItems: 'center' },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  compareRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  personCard: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    alignItems: 'center',
    gap: 4,
  },
  timeMiniRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  heartBridge: { alignItems: 'center', justifyContent: 'center', width: 22 },
  timelineCard: { borderWidth: 1, padding: 14, gap: 11 },
  timelineHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  trackBlock: { gap: 4 },
  trackBg: { height: 14, borderRadius: 7, overflow: 'hidden', position: 'relative' },
  trackBar: { position: 'absolute', top: 0, bottom: 0, borderRadius: 7 },
  overlapBg: { height: 6, borderRadius: 3, overflow: 'hidden', position: 'relative' },
  overlapFill: { position: 'absolute', top: 0, bottom: 0, borderRadius: 3 },
  axisLabels: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
});
