import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { Clock, Coffee, Heart, Moon, Sparkles, Sun } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { UserAvatar } from '../../src/components/UserAvatar';
import { formatDurationMinutes, formatLocalDateKey } from '../../src/utils/format';
import { fontForLang, getTranslations } from '../../src/i18n/translations';
import { SleepSessionRecord } from '../../src/types/domain';
import {
  AnalyzedBout,
  analyzeSleepNights,
  averageDuration,
  getOvernightBarRange,
} from '../../src/features/device-status/sleepAnalytics';

function SyncRing({
  score,
  accent,
  trackColor,
  textColor,
  subLabel,
}: {
  score: number | null;
  accent: string;
  trackColor: string;
  textColor: string;
  subLabel: string;
}) {
  const size = 94;
  const stroke = 8;
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const offset =
    score === null ? circ : circ * (1 - Math.min(100, Math.max(0, score)) / 100);

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={trackColor} strokeWidth={stroke} fill="none" />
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
          {score === null ? '—' : `${score}%`}
        </Text>
        <Text style={{ color: accent, fontSize: 9.5, fontWeight: '700', letterSpacing: 0.6 }}>
          {subLabel}
        </Text>
      </View>
    </View>
  );
}

function tierLabel(tier: AnalyzedBout['tier'], isFa: boolean): string {
  switch (tier) {
    case 'pattern_likely':
      return isFa ? 'الگوی خواب احتمالی' : 'Strong rest pattern';
    case 'estimated_rest':
      return isFa ? 'استراحت برآوردشده' : 'Estimated rest';
    case 'brief_idle':
      return isFa ? 'بی‌حرکتی کوتاه' : 'Brief idle';
  }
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
  const isFa = language === 'fa';

  const combinedSessions = useMemo<SleepSessionRecord[]>(() => {
    const todayKey = formatLocalDateKey();
    const list = [...sleepSessions];
    const hasTodaySelf = list.some((s) => s.dateKey === todayKey && s.userId === authUserId);
    const hasTodayPartner = list.some((s) => s.dateKey === todayKey && s.userId !== authUserId);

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
        confidenceNote: 'Estimated from continuous phone stillness',
        updatedAt: new Date().toISOString(),
      };
    };

    if (trackingEnv?.isLikelySleeping && authUserId && !hasTodaySelf) {
      const live = makeLive(`live-self-${todayKey}`, authUserId, trackingEnv.sleepStartedAt);
      if (live) list.push(live);
    }
    if (isPaired && partner.isLikelySleeping && !hasTodayPartner) {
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
    for (const n of nights) {
      max = Math.max(max, n.selfMain?.durationMinutes ?? 0, n.partnerMain?.durationMinutes ?? 0);
    }
    return max;
  }, [nights]);

  const selfRange = getOvernightBarRange(night?.selfMain ?? null);
  const partnerRange = getOvernightBarRange(night?.partnerMain ?? null);
  const overlapLeft = Math.max(selfRange.startPct, partnerRange.startPct);
  const overlapRight = Math.min(
    selfRange.startPct + selfRange.widthPct,
    partnerRange.startPct + partnerRange.widthPct,
  );
  const overlapWidth = Math.max(0, overlapRight - overlapLeft);

  const formatDayHeader = (dateKey: string) => {
    const d = new Date(`${dateKey}T12:00:00`);
    if (Number.isNaN(d.getTime())) return dateKey;
    return d.toLocaleDateString(isFa ? 'fa-IR' : 'en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    });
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
        <View style={{ flex: 1 }}>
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
            {isFa ? 'خواب و ریتم شبانه' : 'Sleep & Rhythm'}
          </Text>
          <Text
            style={[
              styles.subtitle,
              {
                color: theme.colors.secondaryText,
                fontFamily: fontForLang(language, 'regular'),
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          >
            {night
              ? formatDayHeader(night.dateKey)
              : isFa
                ? 'برآورد هوشمند از آرامش گوشی در شب'
                : 'Gentle overnight stillness insights for two'}
          </Text>
        </View>
        <View style={[styles.iconBadge, { backgroundColor: theme.colors.accentSubtle }]}>
          <Moon size={19} color={theme.colors.primaryAccent} />
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {!night ? (
          <SurfaceCard elevated>
            <View style={{ alignItems: 'center', paddingVertical: 28, gap: 12 }}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.colors.elevatedSurface }]}>
                <Sparkles size={24} color={theme.colors.champagne} />
              </View>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 16,
                  fontFamily: fontForLang(language, 'bold'),
                  textAlign: 'center',
                }}
              >
                {isFa ? 'هنوز الگوی خوابی ثبت نشده' : 'No rest patterns recorded yet'}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 13,
                  lineHeight: 20,
                  textAlign: 'center',
                  maxWidth: 280,
                  fontFamily: fontForLang(language, 'regular'),
                }}
              >
                {isFa
                  ? 'کنارت از سکون طولانی و خاموش بودن صفحه در طول شب برای برآورد ملایم استراحت شما استفاده می‌کند.'
                  : 'Beside gently estimates rest from continuous overnight phone stillness and screen-off periods — never medical claims.'}
              </Text>
            </View>
          </SurfaceCard>
        ) : (
          <>
            {/* Hero Sync & Night Summary Card */}
            <SurfaceCard elevated>
              <View style={[styles.heroRow, isFa && { flexDirection: 'row-reverse' }]}>
                <SyncRing
                  score={night.syncScore}
                  accent={theme.colors.primaryAccent}
                  trackColor={theme.colors.elevatedSurface}
                  textColor={theme.colors.primaryText}
                  subLabel={isFa ? 'هماهنگی' : 'RHYTHM'}
                />
                <View style={{ flex: 1, gap: 10 }}>
                  <View style={[styles.personMini, isFa && { flexDirection: 'row-reverse' }]}>
                    <View style={{ padding: 2, borderRadius: 999, borderWidth: 1.5, borderColor: theme.colors.secondaryAccent }}>
                      <UserAvatar avatarId={selfProfile.avatarId} size={28} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }}>
                        {isFa ? 'شما' : selfProfile.name || 'You'}
                      </Text>
                      <Text
                        style={{
                          color: theme.colors.primaryText,
                          fontSize: 17,
                          fontFamily: fontForLang(language, 'bold'),
                        }}
                      >
                        {night.selfMain ? formatDurationMinutes(night.selfMain.durationMinutes, language) : '—'}
                      </Text>
                    </View>
                    <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
                      {night.selfMain
                        ? `${night.selfMain.startHHmm} → ${night.selfMain.isOngoing ? (isFa ? 'اکنون' : 'Now') : night.selfMain.wakeHHmm || '—'}`
                        : '—'}
                    </Text>
                  </View>

                  <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

                  <View style={[styles.personMini, isFa && { flexDirection: 'row-reverse' }]}>
                    <View style={{ padding: 2, borderRadius: 999, borderWidth: 1.5, borderColor: theme.colors.primaryAccent }}>
                      <UserAvatar avatarId={partner.avatarId} size={28} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }}>
                        {isPaired ? partner.name : isFa ? 'همسفر' : 'Partner'}
                      </Text>
                      <Text
                        style={{
                          color: theme.colors.primaryText,
                          fontSize: 17,
                          fontFamily: fontForLang(language, 'bold'),
                        }}
                      >
                        {night.partnerMain ? formatDurationMinutes(night.partnerMain.durationMinutes, language) : '—'}
                      </Text>
                    </View>
                    <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
                      {night.partnerMain
                        ? `${night.partnerMain.startHHmm} → ${night.partnerMain.isOngoing ? (isFa ? 'اکنون' : 'Now') : night.partnerMain.wakeHHmm || '—'}`
                        : '—'}
                    </Text>
                  </View>
                </View>
              </View>

              <View
                style={[
                  styles.heroFoot,
                  { backgroundColor: theme.colors.elevatedSurface, borderRadius: theme.radii.sm },
                  isFa && { flexDirection: 'row-reverse' },
                ]}
              >
                <Heart size={13} color={theme.colors.primaryAccent} />
                <Text
                  style={{
                    color: theme.colors.secondaryText,
                    fontSize: 12,
                    flex: 1,
                    textAlign: isFa ? 'right' : 'left',
                    fontFamily: fontForLang(language, 'medium'),
                  }}
                >
                  {night.selfMain && night.partnerMain && night.bedDeltaMinutes !== null
                    ? isFa
                      ? `هم‌پوشانی: ${formatDurationMinutes(night.overlapMinutes, language)} • اختلاف خواب: ${formatDurationMinutes(night.bedDeltaMinutes, language)}`
                      : `Shared rest: ${formatDurationMinutes(night.overlapMinutes, language)} • Bedtime gap: ${formatDurationMinutes(night.bedDeltaMinutes, language)}`
                    : isFa
                      ? 'برای محاسبه هماهنگی، داده هر دو نفر لازم است.'
                      : 'Both partners need a night recorded to compute shared overlap.'}
                </Text>
              </View>
            </SurfaceCard>

            {/* Dual Overnight Timeline */}
            <SurfaceCard>
              <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                <Clock size={15} color={theme.colors.champagne} />
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 14.5,
                    fontFamily: fontForLang(language, 'semibold'),
                    flex: 1,
                    textAlign: isFa ? 'right' : 'left',
                  }}
                >
                  {t.sleep.timelineTitle}
                </Text>
                {night.selfMain && (
                  <Text style={{ color: theme.colors.champagne, fontSize: 11, fontWeight: '600' }}>
                    {tierLabel(night.selfMain.tier, isFa)}
                  </Text>
                )}
              </View>

              <View style={styles.axisLabels}>
                <Text style={[styles.axisText, { color: theme.colors.muted }]}>21:00</Text>
                <Text style={[styles.axisText, { color: theme.colors.muted }]}>01:00</Text>
                <Text style={[styles.axisText, { color: theme.colors.muted }]}>05:00</Text>
                <Text style={[styles.axisText, { color: theme.colors.muted }]}>10:00</Text>
              </View>

              <View style={styles.trackBlock}>
                <Text style={[styles.trackName, { color: theme.colors.secondaryText }]}>
                  {isFa ? 'شما' : selfProfile.name || 'You'}
                </Text>
                <View style={[styles.trackRail, { backgroundColor: theme.colors.elevatedSurface }]}>
                  {selfRange.widthPct > 0 && (
                    <View
                      style={[
                        styles.trackFill,
                        {
                          left: `${selfRange.startPct}%`,
                          width: `${selfRange.widthPct}%`,
                          backgroundColor: theme.colors.secondaryAccent,
                        },
                      ]}
                    />
                  )}
                </View>
              </View>

              <View style={styles.trackBlock}>
                <Text style={[styles.trackName, { color: theme.colors.secondaryText }]}>
                  {isPaired ? partner.name : isFa ? 'همسفر' : 'Partner'}
                </Text>
                <View style={[styles.trackRail, { backgroundColor: theme.colors.elevatedSurface }]}>
                  {partnerRange.widthPct > 0 && (
                    <View
                      style={[
                        styles.trackFill,
                        {
                          left: `${partnerRange.startPct}%`,
                          width: `${partnerRange.widthPct}%`,
                          backgroundColor: theme.colors.primaryAccent,
                        },
                      ]}
                    />
                  )}
                </View>
              </View>

              {overlapWidth > 0 && (
                <View style={styles.trackBlock}>
                  <Text style={[styles.trackName, { color: theme.colors.champagne }]}>
                    {isFa ? 'با هم' : 'Overlap'}
                  </Text>
                  <View style={[styles.trackRail, { backgroundColor: theme.colors.elevatedSurface }]}>
                    <View
                      style={[
                        styles.trackFill,
                        {
                          left: `${overlapLeft}%`,
                          width: `${overlapWidth}%`,
                          backgroundColor: theme.colors.champagne,
                        },
                      ]}
                    />
                  </View>
                </View>
              )}
            </SurfaceCard>

            {/* 7-Night Rhythm Bar Chart */}
            <SurfaceCard>
              <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                <Sun size={15} color={theme.colors.primaryAccent} />
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 14.5,
                    fontFamily: fontForLang(language, 'semibold'),
                    flex: 1,
                    textAlign: isFa ? 'right' : 'left',
                  }}
                >
                  {isFa ? 'روند شب‌های اخیر' : 'Recent Nights'}
                </Text>
              </View>

              <View style={styles.barsWrap}>
                {nights.map((n) => {
                  const active = n.dateKey === night.dateKey;
                  const sH = n.selfMain ? Math.max(12, Math.round((n.selfMain.durationMinutes / maxChartMin) * 76)) : 4;
                  const pH = n.partnerMain ? Math.max(12, Math.round((n.partnerMain.durationMinutes / maxChartMin) * 76)) : 4;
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
                        active && {
                          backgroundColor: theme.colors.accentSubtle,
                          borderRadius: 12,
                        },
                      ]}
                    >
                      <View style={styles.barPair}>
                        <View
                          style={[
                            styles.bar,
                            {
                              height: sH,
                              backgroundColor: n.selfMain
                                ? theme.colors.secondaryAccent
                                : theme.colors.border,
                            },
                          ]}
                        />
                        <View
                          style={[
                            styles.bar,
                            {
                              height: pH,
                              backgroundColor: n.partnerMain
                                ? theme.colors.primaryAccent
                                : theme.colors.border,
                            },
                          ]}
                        />
                      </View>
                      <Text
                        style={{
                          color: active ? theme.colors.primaryText : theme.colors.muted,
                          fontSize: 11,
                          fontWeight: active ? '700' : '500',
                        }}
                      >
                        {lbl}
                      </Text>
                    </SnappyPressable>
                  );
                })}
              </View>

              <View style={[styles.avgRow, { borderTopColor: theme.colors.border }]}>
                <View style={styles.avgCell}>
                  <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
                    {isFa ? 'میانگین شما' : 'Your avg'}
                  </Text>
                  <Text style={{ color: theme.colors.secondaryAccent, fontSize: 15, fontWeight: '700' }}>
                    {avgSelf ? formatDurationMinutes(avgSelf, language) : '—'}
                  </Text>
                </View>
                <View style={styles.avgCell}>
                  <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
                    {isFa ? 'میانگین همسفر' : 'Partner avg'}
                  </Text>
                  <Text style={{ color: theme.colors.primaryAccent, fontSize: 15, fontWeight: '700' }}>
                    {avgPartner ? formatDurationMinutes(avgPartner, language) : '—'}
                  </Text>
                </View>
              </View>
            </SurfaceCard>

            {/* Daytime Naps & Individual Bouts */}
            {night.naps.length > 0 && (
              <SurfaceCard>
                <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                  <Coffee size={15} color={theme.colors.info} />
                  <Text
                    style={{
                      color: theme.colors.primaryText,
                      fontSize: 14.5,
                      fontFamily: fontForLang(language, 'semibold'),
                    }}
                  >
                    {isFa ? 'چرت‌های روزانه' : 'Daytime Naps'}
                  </Text>
                </View>
                {night.naps.map((nap) => (
                  <View
                    key={nap.id}
                    style={[styles.napRow, { borderTopColor: theme.colors.border }]}
                  >
                    <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                      {nap.userId === authUserId ? (isFa ? 'شما' : 'You') : partner.name}
                    </Text>
                    <Text style={{ color: theme.colors.secondaryText, fontSize: 12.5 }}>
                      {nap.startHHmm} → {nap.isOngoing ? (isFa ? 'اکنون' : 'Now') : nap.wakeHHmm || '—'}
                    </Text>
                    <Text style={{ color: theme.colors.info, fontSize: 12.5, fontWeight: '700' }}>
                      {formatDurationMinutes(nap.durationMinutes, language)}
                    </Text>
                  </View>
                ))}
              </SurfaceCard>
            )}

            <Text
              style={{
                color: theme.colors.muted,
                fontSize: 11.5,
                lineHeight: 17,
                textAlign: 'center',
                paddingHorizontal: 10,
                fontFamily: fontForLang(language, 'regular'),
              }}
            >
              {t.sleep.disclaimer}
            </Text>
          </>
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
    gap: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: { fontSize: 23, lineHeight: 29 },
  subtitle: { fontSize: 12.5, marginTop: 2 },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 120 },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroRow: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  ringCenter: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  personMini: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  divider: { height: StyleSheet.hairlineWidth },
  heroFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginTop: 14,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  axisLabels: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
    paddingLeft: 56,
  },
  axisText: { fontSize: 10.5 },
  trackBlock: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  trackName: { width: 46, fontSize: 11.5, fontWeight: '600' },
  trackRail: { flex: 1, height: 12, borderRadius: 6, overflow: 'hidden', position: 'relative' },
  trackFill: { position: 'absolute', top: 0, bottom: 0, borderRadius: 6 },
  barsWrap: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-around',
    height: 110,
    gap: 4,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingVertical: 8,
    gap: 6,
  },
  barPair: { flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 78 },
  bar: { width: 8, borderRadius: 4 },
  avgRow: {
    flexDirection: 'row',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  avgCell: { flex: 1, alignItems: 'center', gap: 2 },
  napRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: 10,
    marginTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
});
