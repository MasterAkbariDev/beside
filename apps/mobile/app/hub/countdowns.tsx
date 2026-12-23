import React, { useMemo, useState } from 'react';
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Calendar, CalendarHeart, Plus, Repeat, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { fontForLang } from '../../src/i18n/translations';
import { useNow } from '../../src/hooks/useNow';
import { apiCreateCountdown, apiDeleteCountdown } from '../../src/services/apiClient';
import { CountdownRepeat, resolveNextOccurrence } from '../../src/features/hub/countdownUtils';
import { DatePickerModal, formatReadableDate } from '../../src/features/hub/DatePickerModal';

const EMOJIS = ['✈️', '💍', '🎂', '🌹', '🏡', '🎉', '☕', '❤️'];

const PRESETS: Array<{ emoji: string; en: string; fa: string; days: number; repeat: CountdownRepeat }> = [
  { emoji: '🎂', en: 'Birthday', fa: 'تولد', days: 30, repeat: 'yearly' },
  { emoji: '💍', en: 'Anniversary', fa: 'سالگرد', days: 90, repeat: 'yearly' },
  { emoji: '✈️', en: 'Next trip', fa: 'سفر بعدی', days: 14, repeat: 'none' },
  { emoji: '🌹', en: 'Date night', fa: 'قرار عاشقانه', days: 3, repeat: 'none' },
];

function addDaysISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function CountdownsScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const nowMs = useNow(60_000);

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const countdowns = useAppStore((s) => s.countdowns);
  const setCoupleHubData = useAppStore((s) => s.setCoupleHubData);

  const [title, setTitle] = useState('');
  const [dateStr, setDateStr] = useState(addDaysISO(7));
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [emoji, setEmoji] = useState('🎂');
  const [repeatYearly, setRepeatYearly] = useState(false);

  const sorted = useMemo(() => {
    return countdowns
      .map((c) => {
        const rep: CountdownRepeat = c.repeat === 'yearly' ? 'yearly' : 'none';
        const resolved = resolveNextOccurrence(c.targetAt, rep, nowMs);
        return resolved ? { ...c, repeat: rep, resolved } : null;
      })
      .filter((c): c is NonNullable<typeof c> => c !== null)
      .sort((a, b) => a.resolved.nextMs - b.resolved.nextMs);
  }, [countdowns, nowMs]);

  const hero = sorted.find((c) => !c.resolved.isPast) ?? sorted[0] ?? null;

  const onCreate = async () => {
    if (!accessToken || !serverBaseUrl || !title.trim()) return;
    const parsed = Date.parse(`${dateStr.trim()}T12:00:00Z`);
    if (!Number.isFinite(parsed)) {
      Alert.alert(
        isFa ? 'تاریخ نامعتبر' : 'Invalid date',
        isFa ? 'تاریخ را به فرمت YYYY-MM-DD وارد کنید.' : 'Use YYYY-MM-DD format.',
      );
      return;
    }
    const created = await apiCreateCountdown(serverBaseUrl, accessToken, {
      title: title.trim(),
      targetAt: new Date(parsed).toISOString(),
      emoji,
      repeat: repeatYearly ? 'yearly' : 'none',
    });
    if (created) {
      setTitle('');
      setRepeatYearly(false);
      setCoupleHubData({ countdowns: [...countdowns, created] });
    }
  };

  const onDelete = async (id: string) => {
    if (!accessToken || !serverBaseUrl) return;
    if (await apiDeleteCountdown(serverBaseUrl, accessToken, id)) {
      setCoupleHubData({ countdowns: countdowns.filter((c) => c.id !== id) });
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 }]}>
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
        >
          <ArrowLeft size={18} color={theme.colors.primaryText} />
        </SnappyPressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold'), textAlign: isFa ? 'right' : 'left' }]}>
            {isFa ? 'روزشمار و مناسبت‌ها' : 'Countdowns'}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {hero ? (
          <View style={[styles.heroCard, { backgroundColor: '#291B2D', borderColor: theme.colors.primaryAccent }]}>
            <Text style={{ fontSize: 38 }}>{hero.emoji}</Text>
            <Text style={{ color: '#F6F2F4', fontSize: 20, fontFamily: fontForLang(language, 'bold'), marginTop: 6 }}>
              {hero.title}
            </Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 }}>
              <Text style={{ color: theme.colors.primaryAccent, fontSize: 12 }}>
                {hero.resolved.displayDate} · {hero.resolved.isPast ? (isFa ? 'گذشته' : 'Ago') : (isFa ? 'مانده' : 'Left')}
              </Text>
              {hero.repeat === 'yearly' ? (
                <View style={styles.yearlyPill}>
                  <Repeat size={10} color="#F0C987" />
                  <Text style={{ color: '#F0C987', fontSize: 10, fontWeight: '700' }}>
                    {isFa ? 'سالانه' : 'Yearly'}
                  </Text>
                </View>
              ) : null}
            </View>
            <View style={styles.tickerRow}>
              <View style={styles.tickerBox}>
                <Text style={styles.tickerNum}>{hero.resolved.days}</Text>
                <Text style={styles.tickerLbl}>{isFa ? 'روز' : 'DAYS'}</Text>
              </View>
              <View style={styles.tickerBox}>
                <Text style={styles.tickerNum}>{hero.resolved.hours}</Text>
                <Text style={styles.tickerLbl}>{isFa ? 'ساعت' : 'HRS'}</Text>
              </View>
              <View style={styles.tickerBox}>
                <Text style={styles.tickerNum}>{hero.resolved.mins}</Text>
                <Text style={styles.tickerLbl}>{isFa ? 'دقیقه' : 'MIN'}</Text>
              </View>
            </View>
          </View>
        ) : (
          <SurfaceCard>
            <View style={{ alignItems: 'center', paddingVertical: 14, gap: 6 }}>
              <CalendarHeart size={28} color={theme.colors.primaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 15, fontWeight: '700' }}>
                {isFa ? 'هنوز مناسبتی ندارید' : 'No countdowns yet'}
              </Text>
            </View>
          </SurfaceCard>
        )}

        <SurfaceCard>
          <Text style={{ color: theme.colors.primaryText, fontSize: 14.5, fontFamily: fontForLang(language, 'bold'), marginBottom: 8 }}>
            {isFa ? 'مناسبت جدید' : 'New Event'}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, marginBottom: 10 }}>
            {PRESETS.map((p) => (
              <Pressable
                key={p.en}
                onPress={() => {
                  setEmoji(p.emoji);
                  setTitle(isFa ? p.fa : p.en);
                  setDateStr(addDaysISO(p.days));
                  setRepeatYearly(p.repeat === 'yearly');
                }}
                style={[styles.presetPill, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <Text style={{ color: theme.colors.primaryText, fontSize: 12 }}>
                  {p.emoji} {isFa ? p.fa : p.en}
                </Text>
              </Pressable>
            ))}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, marginBottom: 10 }}>
            {EMOJIS.map((em) => (
              <Pressable
                key={em}
                onPress={() => setEmoji(em)}
                style={[
                  styles.emojiBtn,
                  {
                    backgroundColor: emoji === em ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                    borderColor: emoji === em ? theme.colors.primaryAccent : theme.colors.border,
                  },
                ]}
              >
                <Text style={{ fontSize: 18 }}>{em}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <TextInput
            value={title}
            onChangeText={setTitle}
            placeholder={isFa ? 'نام مناسبت (مثلاً تولد)' : 'Event name (e.g. Birthday)'}
            placeholderTextColor={theme.colors.muted}
            style={[styles.input, { color: theme.colors.primaryText, backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border, textAlign: isFa ? 'right' : 'left' }]}
          />

          <View style={[styles.repeatRow, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}>
            <Repeat size={15} color={theme.colors.champagne} />
            <Text style={{ flex: 1, color: theme.colors.primaryText, fontSize: 13, fontWeight: '600', textAlign: isFa ? 'right' : 'left' }}>
              {isFa ? 'تکرار هر سال (تولد، سالگرد)' : 'Repeat every year'}
            </Text>
            <Switch
              value={repeatYearly}
              onValueChange={setRepeatYearly}
              trackColor={{ false: theme.colors.border, true: theme.colors.primaryAccent }}
            />
          </View>

          <View style={{ flexDirection: 'row', gap: 6, marginTop: 8, flexWrap: 'wrap' }}>
            {[{ lbl: '+1d', d: 1 }, { lbl: '+1w', d: 7 }, { lbl: '+1m', d: 30 }, { lbl: '+1y', d: 365 }].map((q) => (
              <Pressable
                key={q.lbl}
                onPress={() => setDateStr(addDaysISO(q.d))}
                style={[styles.quickDate, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <Text style={{ color: theme.colors.secondaryAccent, fontSize: 12, fontWeight: '700' }}>{q.lbl}</Text>
              </Pressable>
            ))}
          </View>

          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
            <Pressable
              onPress={() => setDatePickerOpen(true)}
              style={[
                styles.datePickBtn,
                {
                  flex: 1,
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                },
              ]}
            >
              <Calendar size={15} color={theme.colors.primaryAccent} />
              <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, fontWeight: '600', flex: 1 }}>
                {formatReadableDate(dateStr, isFa)}
              </Text>
              <Text style={{ color: theme.colors.muted, fontSize: 11 }}>
                {isFa ? 'تغییر' : 'Change'}
              </Text>
            </Pressable>
            <SnappyPressable
              onPress={onCreate}
              style={[styles.addBtn, { backgroundColor: theme.colors.primaryAccent }]}
            >
              <Plus size={16} color="#13111C" />
              <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 13 }}>
                {isFa ? 'افزودن' : 'Add'}
              </Text>
            </SnappyPressable>
          </View>
        </SurfaceCard>

        <DatePickerModal
          visible={datePickerOpen}
          value={dateStr}
          isFa={isFa}
          onSelect={(iso) => setDateStr(iso)}
          onClose={() => setDatePickerOpen(false)}
          title={isFa ? 'انتخاب تاریخ مناسبت' : 'Select Event Date'}
        />

        {sorted.map((c) => (
          <SurfaceCard key={c.id}>
            <View style={[styles.row, isFa && { flexDirection: 'row-reverse' }]}>
              <View style={[styles.calBadge, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}>
                <Text style={{ fontSize: 20 }}>{c.emoji}</Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 15, fontFamily: fontForLang(language, 'bold') }}>
                    {c.title}
                  </Text>
                  {c.repeat === 'yearly' ? (
                    <View style={styles.yearlyPill}>
                      <Repeat size={9} color="#F0C987" />
                      <Text style={{ color: '#F0C987', fontSize: 9.5, fontWeight: '700' }}>
                        {isFa ? 'سالانه' : 'Yearly'}
                      </Text>
                    </View>
                  ) : null}
                </View>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
                  {c.resolved.displayDate}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', marginEnd: 6 }}>
                <Text style={{ color: theme.colors.primaryAccent, fontSize: 20, fontWeight: '800' }}>
                  {c.resolved.days}
                </Text>
                <Text style={{ color: theme.colors.muted, fontSize: 10 }}>
                  {c.resolved.isPast ? (isFa ? 'روز پیش' : 'days ago') : (isFa ? 'روز مانده' : 'days left')}
                </Text>
              </View>
              <Pressable onPress={() => onDelete(c.id)} hitSlop={8}>
                <Trash2 size={16} color={theme.colors.muted} />
              </Pressable>
            </View>
          </SurfaceCard>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12 },
  backBtn: { width: 38, height: 38, borderRadius: 13, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 21, lineHeight: 27 },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  heroCard: { borderRadius: 24, borderWidth: 1.5, padding: 22, alignItems: 'center' },
  yearlyPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: 'rgba(240, 201, 135, 0.16)',
  },
  tickerRow: { flexDirection: 'row', gap: 10, marginTop: 16, width: '100%' },
  tickerBox: { flex: 1, borderRadius: 16, paddingVertical: 12, backgroundColor: 'rgba(255,255,255,0.06)', alignItems: 'center' },
  tickerNum: { color: '#F6F2F4', fontSize: 24, fontWeight: '800', fontVariant: ['tabular-nums'] },
  tickerLbl: { color: '#B9AFC2', fontSize: 10, fontWeight: '700', letterSpacing: 1, marginTop: 2 },
  presetPill: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  emojiBtn: { width: 38, height: 38, borderRadius: 12, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 9, fontSize: 13.5 },
  datePickBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 11,
  },
  repeatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1,
  },
  quickDate: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 15, borderRadius: 12, justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  calBadge: { width: 46, height: 46, borderRadius: 14, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
