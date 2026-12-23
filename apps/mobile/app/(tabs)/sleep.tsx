import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Coffee, Heart, Moon, Route, Sun } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { UserAvatar } from '../../src/components/UserAvatar';
import { formatDurationMinutes, formatLocalDateKey } from '../../src/utils/format';
import { fontForLang } from '../../src/i18n/translations';
import { SleepSessionRecord } from '../../src/types/domain';
import {
  analyzeSleepNights,
  averageDuration,
  getOvernightBarRange,
} from '../../src/features/device-status/sleepAnalytics';

function PersonStatusTile({
  name,
  avatarId,
  initials,
  accent,
  isSleeping,
  durationText,
  windowText,
  isFa,
  surfaceBg,
  borderColor,
  textPrimary,
  textSecondary,
  textMuted,
}: {
  name: string;
  avatarId?: string;
  initials?: string;
  accent: string;
  isSleeping: boolean;
  durationText: string;
  windowText: string;
  isFa: boolean;
  surfaceBg: string;
  borderColor: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
}) {
  return (
    <View style={[styles.personTile, { backgroundColor: surfaceBg, borderColor }]}>
      <View style={[styles.personHead, isFa && { flexDirection: 'row-reverse' }]}>
        <View style={[styles.avatarRing, { borderColor: accent }]}>
          <UserAvatar avatarId={avatarId} initials={initials} size={34} />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            numberOfLines={1}
            style={{ color: textPrimary, fontSize: 13.5, fontWeight: '700', textAlign: isFa ? 'right' : 'left' }}
          >
            {name}
          </Text>
          <View style={[styles.stateRow, isFa && { flexDirection: 'row-reverse' }]}>
            {isSleeping ? (
              <Moon size={11} color={accent} />
            ) : (
              <Sun size={11} color="#F0C987" />
            )}
            <Text style={{ color: isSleeping ? accent : textSecondary, fontSize: 11, fontWeight: '600' }}>
              {isSleeping ? (isFa ? 'استراحت' : 'Resting') : (isFa ? 'بیدار' : 'Awake')}
            </Text>
          </View>
        </View>
      </View>

      <Text style={{ color: textPrimary, fontSize: 20, fontWeight: '800', marginTop: 10, textAlign: isFa ? 'right' : 'left' }}>
        {durationText}
      </Text>
      <Text style={{ color: textMuted, fontSize: 11.5, marginTop: 2, textAlign: isFa ? 'right' : 'left' }}>
        {windowText}
      </Text>
    </View>
  );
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
  const language = useAppStore((s) => s.language);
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
        confidenceNote: 'Estimated from overnight phone stillness',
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

  const formatPillDay = (dateKey: string) => {
    const d = new Date(`${dateKey}T12:00:00`);
    if (Number.isNaN(d.getTime())) return dateKey;
    return d.toLocaleDateString(isFa ? 'fa-IR' : 'en-US', {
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
      {/* Header + Journeys / Sleep Switcher */}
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
          {isFa ? 'خواب' : 'Sleep'}
        </Text>

        <View
          style={[
            styles.switcher,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          <Pressable
            onPress={() => router.replace('/(tabs)/history')}
            style={styles.switchBtn}
          >
            <Route size={13} color={theme.colors.muted} />
            <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5, fontWeight: '600' }}>
              {isFa ? 'مسیرها' : 'Journeys'}
            </Text>
          </Pressable>
          <View style={[styles.switchBtn, { backgroundColor: theme.colors.accentSubtle }]}>
            <Moon size={13} color={theme.colors.primaryAccent} />
            <Text style={{ color: theme.colors.primaryAccent, fontSize: 11.5, fontWeight: '700' }}>
              {isFa ? 'خواب' : 'Sleep'}
            </Text>
          </View>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Side-by-side Live Rest Cards — always visible and clear */}
        <View style={styles.pairRow}>
          <PersonStatusTile
            name={isFa ? 'شما' : selfProfile.name || 'You'}
            avatarId={selfProfile.avatarId}
            initials={selfProfile.name?.slice(0, 1).toUpperCase() || 'Y'}
            accent={theme.colors.secondaryAccent}
            isSleeping={Boolean(trackingEnv?.isLikelySleeping)}
            durationText={
              night?.selfMain
                ? formatDurationMinutes(night.selfMain.durationMinutes, language)
                : '—'
            }
            windowText={
              night?.selfMain
                ? `${night.selfMain.startHHmm} → ${night.selfMain.isOngoing ? (isFa ? 'اکنون' : 'Now') : night.selfMain.wakeHHmm || '—'}`
                : isFa
                  ? 'داده‌ای نیست'
                  : 'No night yet'
            }
            isFa={isFa}
            surfaceBg={theme.colors.surface}
            borderColor={theme.colors.border}
            textPrimary={theme.colors.primaryText}
            textSecondary={theme.colors.secondaryText}
            textMuted={theme.colors.muted}
          />
          <PersonStatusTile
            name={isPaired ? partner.name : isFa ? 'همسفر' : 'Partner'}
            avatarId={partner.avatarId}
            initials={partner.initials || 'P'}
            accent={theme.colors.primaryAccent}
            isSleeping={Boolean(isPaired && partner.isLikelySleeping)}
            durationText={
              night?.partnerMain
                ? formatDurationMinutes(night.partnerMain.durationMinutes, language)
                : '—'
            }
            windowText={
              night?.partnerMain
                ? `${night.partnerMain.startHHmm} → ${night.partnerMain.isOngoing ? (isFa ? 'اکنون' : 'Now') : night.partnerMain.wakeHHmm || '—'}`
                : isFa
                  ? 'داده‌ای نیست'
                  : 'No night yet'
            }
            isFa={isFa}
            surfaceBg={theme.colors.surface}
            borderColor={theme.colors.border}
            textPrimary={theme.colors.primaryText}
            textSecondary={theme.colors.secondaryText}
            textMuted={theme.colors.muted}
          />
        </View>

        {!night ? (
          <SurfaceCard elevated>
            <View style={{ alignItems: 'center', paddingVertical: 26, gap: 10 }}>
              <View style={[styles.emptyIcon, { backgroundColor: theme.colors.accentSubtle }]}>
                <Moon size={26} color={theme.colors.primaryAccent} />
              </View>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 16,
                  fontFamily: fontForLang(language, 'bold'),
                  textAlign: 'center',
                }}
              >
                {isFa ? 'هنوز شبی ثبت نشده' : 'No sleep nights recorded yet'}
              </Text>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 13,
                  lineHeight: 20,
                  textAlign: 'center',
                  maxWidth: 270,
                }}
              >
                {isFa
                  ? 'وقتی گوشی شب‌هنگام برای مدت طولانی خاموش و بی‌حرکت باشد، برآورد استراحت این‌جا نمایش داده می‌شود.'
                  : 'Rest estimates appear here automatically after long overnight screen-off stillness.'}
              </Text>
            </View>
          </SurfaceCard>
        ) : (
          <>
            {/* Day Selector Pills */}
            {nights.length > 1 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 7 }}
              >
                {[...nights].reverse().map((n) => {
                  const active = n.dateKey === night.dateKey;
                  return (
                    <Pressable
                      key={n.dateKey}
                      onPress={() => setSelectedKey(n.dateKey)}
                      style={[
                        styles.dayPill,
                        {
                          backgroundColor: active ? theme.colors.primaryAccent : theme.colors.surface,
                          borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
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

            {/* Simple Overnight Timeline */}
            <SurfaceCard>
              <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                <Heart size={15} color={theme.colors.primaryAccent} />
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 14.5,
                    fontFamily: fontForLang(language, 'bold'),
                    flex: 1,
                    textAlign: isFa ? 'right' : 'left',
                  }}
                >
                  {isFa ? 'بازه استراحت شبانه' : 'Overnight Window'}
                </Text>
                {night.syncScore !== null ? (
                  <Text style={{ color: theme.colors.primaryAccent, fontSize: 12.5, fontWeight: '800' }}>
                    {night.syncScore}% {isFa ? 'هماهنگ' : 'sync'}
                  </Text>
                ) : null}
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
                    {isFa ? 'مشترک' : 'Overlap'}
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

            {/* 7-Night Bar Chart */}
            <SurfaceCard>
              <Text
                style={{
                  color: theme.colors.primaryText,
                  fontSize: 14.5,
                  fontFamily: fontForLang(language, 'bold'),
                  marginBottom: 10,
                  textAlign: isFa ? 'right' : 'left',
                }}
              >
                {isFa ? 'شب‌های اخیر' : 'Recent Nights'}
              </Text>
              <View style={styles.barsWrap}>
                {nights.slice(-7).map((n) => {
                  const active = n.dateKey === night.dateKey;
                  const sH = n.selfMain ? Math.max(10, Math.round((n.selfMain.durationMinutes / maxChartMin) * 74)) : 4;
                  const pH = n.partnerMain ? Math.max(10, Math.round((n.partnerMain.durationMinutes / maxChartMin) * 74)) : 4;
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
                        active && { backgroundColor: theme.colors.accentSubtle, borderRadius: 12 },
                      ]}
                    >
                      <View style={styles.barPair}>
                        <View
                          style={[
                            styles.bar,
                            {
                              height: sH,
                              backgroundColor: n.selfMain ? theme.colors.secondaryAccent : theme.colors.border,
                            },
                          ]}
                        />
                        <View
                          style={[
                            styles.bar,
                            {
                              height: pH,
                              backgroundColor: n.partnerMain ? theme.colors.primaryAccent : theme.colors.border,
                            },
                          ]}
                        />
                      </View>
                      <Text style={{ color: active ? theme.colors.primaryText : theme.colors.muted, fontSize: 11, fontWeight: active ? '700' : '500' }}>
                        {lbl}
                      </Text>
                    </SnappyPressable>
                  );
                })}
              </View>
              <View style={[styles.avgRow, { borderTopColor: theme.colors.border }]}>
                <View style={styles.avgCell}>
                  <Text style={{ color: theme.colors.muted, fontSize: 11 }}>{isFa ? 'میانگین شما' : 'Your avg'}</Text>
                  <Text style={{ color: theme.colors.secondaryAccent, fontSize: 15, fontWeight: '700' }}>
                    {avgSelf ? formatDurationMinutes(avgSelf, language) : '—'}
                  </Text>
                </View>
                <View style={styles.avgCell}>
                  <Text style={{ color: theme.colors.muted, fontSize: 11 }}>{isFa ? 'میانگین همسفر' : 'Partner avg'}</Text>
                  <Text style={{ color: theme.colors.primaryAccent, fontSize: 15, fontWeight: '700' }}>
                    {avgPartner ? formatDurationMinutes(avgPartner, language) : '—'}
                  </Text>
                </View>
              </View>
            </SurfaceCard>

            {night.naps.length > 0 && (
              <SurfaceCard>
                <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
                  <Coffee size={15} color={theme.colors.info} />
                  <Text style={{ color: theme.colors.primaryText, fontSize: 14, fontFamily: fontForLang(language, 'bold') }}>
                    {isFa ? 'چرت‌های روزانه' : 'Daytime Naps'}
                  </Text>
                </View>
                {night.naps.map((nap) => (
                  <View key={nap.id} style={[styles.napRow, { borderTopColor: theme.colors.border }]}>
                    <Text style={{ color: theme.colors.primaryText, fontSize: 13, fontWeight: '600' }}>
                      {nap.userId === authUserId ? (isFa ? 'شما' : 'You') : partner.name}
                    </Text>
                    <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
                      {nap.startHHmm} → {nap.isOngoing ? (isFa ? 'اکنون' : 'Now') : nap.wakeHHmm || '—'}
                    </Text>
                    <Text style={{ color: theme.colors.info, fontSize: 12.5, fontWeight: '700' }}>
                      {formatDurationMinutes(nap.durationMinutes, language)}
                    </Text>
                  </View>
                ))}
              </SurfaceCard>
            )}
          </>
        )}

        <Text style={{ color: theme.colors.muted, fontSize: 11.5, textAlign: 'center', lineHeight: 17, paddingHorizontal: 12 }}>
          {isFa
            ? 'برآورد از روی سکون و خاموشی صفحه گوشی در شب است و جایگزین ابزار پزشکی نیست.'
            : 'Estimated from overnight phone stillness — not medical sleep tracking.'}
        </Text>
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
    paddingBottom: 10,
  },
  title: { fontSize: 24, lineHeight: 30 },
  switcher: {
    flexDirection: 'row',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    gap: 3,
  },
  switchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 9,
  },
  scrollContent: { padding: 16, gap: 13, paddingBottom: 112 },
  pairRow: { flexDirection: 'row', gap: 10 },
  personTile: {
    flex: 1,
    borderRadius: 20,
    borderWidth: 1,
    padding: 14,
  },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 9 },
  avatarRing: { padding: 2, borderRadius: 999, borderWidth: 1.5 },
  stateRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 1 },
  emptyIcon: {
    width: 58,
    height: 58,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dayPill: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 10 },
  axisLabels: { flexDirection: 'row', justifyContent: 'space-between', paddingLeft: 56, marginBottom: 6 },
  axisText: { fontSize: 10, fontWeight: '600' },
  trackBlock: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 7 },
  trackName: { width: 48, fontSize: 11.5, fontWeight: '600' },
  trackRail: { flex: 1, height: 12, borderRadius: 6, overflow: 'hidden', position: 'relative' },
  trackFill: { position: 'absolute', top: 0, bottom: 0, borderRadius: 6 },
  barsWrap: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-around', height: 104 },
  barCol: { alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6, gap: 5 },
  barPair: { flexDirection: 'row', alignItems: 'flex-end', gap: 4, height: 78 },
  bar: { width: 8, borderRadius: 4 },
  avgRow: { flexDirection: 'row', borderTopWidth: 1, marginTop: 10, paddingTop: 10 },
  avgCell: { flex: 1, alignItems: 'center', gap: 2 },
  napRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderTopWidth: 1, paddingVertical: 9 },
});
