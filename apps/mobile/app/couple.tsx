import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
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
import {
  ArrowLeft,
  CalendarHeart,
  Check,
  CheckSquare,
  Heart,
  Plus,
  Send,
  Sparkles,
  StickyNote,
  Trash2,
} from 'lucide-react-native';
import { useTheme } from '../src/theme/ThemeProvider';
import { useAppStore } from '../src/stores/useAppStore';
import { SurfaceCard } from '../src/components/SurfaceCard';
import { SnappyPressable } from '../src/components/SnappyPressable';
import { fontForLang } from '../src/i18n/translations';
import { formatDurationMinutes, formatRelativeTime } from '../src/utils/format';
import { translateTogetherState } from '../src/features/geofencing/togetherPresence';
import {
  apiCreateChecklistItem,
  apiCreateCountdown,
  apiDeleteChecklistItem,
  apiDeleteCountdown,
  apiPutStickyNote,
  apiSendPoke,
  apiToggleChecklistItem,
  apiUpdateMood,
  apiUpdateProximity,
} from '../src/services/apiClient';

const MOODS = [
  { emoji: '😊', en: 'Happy', fa: 'خوشحال' },
  { emoji: '❤️', en: 'Missing you', fa: 'دلتنگتم' },
  { emoji: '💼', en: 'Busy', fa: 'سرگرم' },
  { emoji: '😴', en: 'Tired', fa: 'خسته' },
  { emoji: '🚗', en: 'On my way', fa: 'تو راهم' },
  { emoji: '☕', en: 'Relaxing', fa: 'استراحت' },
];

export default function CoupleHubScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const isPaired = useAppStore((s) => s.isPaired);
  const partner = useAppStore((s) => s.partner);
  const togetherState = useAppStore((s) => s.togetherState);
  const togetherDistanceMeters = useAppStore((s) => s.togetherDistanceMeters);
  const timelineEntries = useAppStore((s) => s.timelineEntries);
  const stickyNote = useAppStore((s) => s.stickyNote);
  const countdowns = useAppStore((s) => s.countdowns);
  const checklist = useAppStore((s) => s.checklist);
  const proximityEnabled = useAppStore((s) => s.proximityEnabled);
  const proximityRadiusMeters = useAppStore((s) => s.proximityRadiusMeters);
  const setProximityLocal = useAppStore((s) => s.setProximityLocal);
  const setCoupleHubData = useAppStore((s) => s.setCoupleHubData);
  const refreshCoupleHub = useAppStore((s) => s.refreshCoupleHub);

  const [moodText, setMoodText] = useState('');
  const [selectedEmoji, setSelectedEmoji] = useState('😊');
  const [noteDraft, setNoteDraft] = useState(stickyNote?.text ?? '');
  const [pokeFeedback, setPokeFeedback] = useState<string | null>(null);
  const [newTask, setNewTask] = useState('');
  const [cdTitle, setCdTitle] = useState('');
  const [cdDate, setCdDate] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    refreshCoupleHub().catch(() => {});
  }, [refreshCoupleHub]);

  useEffect(() => {
    setNoteDraft(stickyNote?.text ?? '');
  }, [stickyNote?.text]);

  const recap = useMemo(() => {
    let trips = 0;
    let totalKm = 0;
    let travelMin = 0;
    for (const entry of timelineEntries) {
      if (entry.type === 'trip') {
        trips += 1;
        totalKm += entry.distanceKm ?? 0;
        travelMin += entry.durationMinutes;
      }
    }
    return {
      trips,
      totalKm: Number(totalKm.toFixed(1)),
      travelMin,
      stays: timelineEntries.filter((e) => e.type === 'stay').length,
    };
  }, [timelineEntries]);

  const onSaveMood = async (emoji: string, label: string) => {
    if (!accessToken || !serverBaseUrl) return;
    setSelectedEmoji(emoji);
    setSaving(true);
    try {
      await apiUpdateMood(serverBaseUrl, accessToken, {
        emoji,
        text: moodText.trim() || label,
        ttlHours: 4,
      });
      setPokeFeedback(isFa ? 'حال شما به‌روز شد (۴ ساعت)' : 'Mood shared for 4 hours');
    } finally {
      setSaving(false);
    }
  };

  const onPoke = async () => {
    if (!accessToken || !serverBaseUrl) return;
    const res = await apiSendPoke(
      serverBaseUrl,
      accessToken,
      isFa ? 'به یادتم ❤️' : 'Thinking of you ❤️',
    );
    setPokeFeedback(
      res.ok
        ? isFa
          ? 'یادآوری ارسال شد!'
          : 'Gentle nudge sent!'
        : res.error || (isFa ? 'ارسال نشد' : 'Could not send nudge'),
    );
  };

  const onSaveNote = async () => {
    if (!accessToken || !serverBaseUrl) return;
    setSaving(true);
    try {
      const saved = await apiPutStickyNote(serverBaseUrl, accessToken, noteDraft);
      if (saved) {
        setCoupleHubData({ stickyNote: saved });
        setPokeFeedback(isFa ? 'یادداشت مشترک ذخیره شد' : 'Shared note updated');
      }
    } finally {
      setSaving(false);
    }
  };

  const onAddChecklist = async () => {
    if (!accessToken || !serverBaseUrl || !newTask.trim()) return;
    const created = await apiCreateChecklistItem(serverBaseUrl, accessToken, newTask.trim());
    if (created) {
      setNewTask('');
      setCoupleHubData({ checklist: [created, ...checklist] });
    }
  };

  const onToggleTask = async (id: string, next: boolean) => {
    if (!accessToken || !serverBaseUrl) return;
    const updated = await apiToggleChecklistItem(serverBaseUrl, accessToken, id, next);
    if (updated) {
      setCoupleHubData({
        checklist: checklist.map((it) => (it.id === id ? updated : it)),
      });
    }
  };

  const onDeleteTask = async (id: string) => {
    if (!accessToken || !serverBaseUrl) return;
    if (await apiDeleteChecklistItem(serverBaseUrl, accessToken, id)) {
      setCoupleHubData({ checklist: checklist.filter((it) => it.id !== id) });
    }
  };

  const onAddCountdown = async () => {
    if (!accessToken || !serverBaseUrl || !cdTitle.trim() || !cdDate.trim()) return;
    const parsed = Date.parse(`${cdDate.trim()}T12:00:00Z`);
    if (!Number.isFinite(parsed)) {
      Alert.alert(
        isFa ? 'تاریخ نامعتبر' : 'Invalid date',
        isFa ? 'تاریخ را به صورت YYYY-MM-DD وارد کنید.' : 'Please use YYYY-MM-DD format.',
      );
      return;
    }
    const created = await apiCreateCountdown(serverBaseUrl, accessToken, {
      title: cdTitle.trim(),
      targetAt: new Date(parsed).toISOString(),
      emoji: '✨',
    });
    if (created) {
      setCdTitle('');
      setCdDate('');
      setCoupleHubData({ countdowns: [...countdowns, created] });
    }
  };

  const onDeleteCountdown = async (id: string) => {
    if (!accessToken || !serverBaseUrl) return;
    if (await apiDeleteCountdown(serverBaseUrl, accessToken, id)) {
      setCoupleHubData({ countdowns: countdowns.filter((c) => c.id !== id) });
    }
  };

  const onUpdateProximity = async (patch: { enabled?: boolean; radiusMeters?: number }) => {
    setProximityLocal(patch);
    if (!accessToken || !serverBaseUrl) return;
    await apiUpdateProximity(serverBaseUrl, accessToken, patch).catch(() => {});
  };

  return (
    <View
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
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
            {isFa ? 'فضای دو نفره' : 'Together Hub'}
          </Text>
          <Text
            style={{
              color: theme.colors.secondaryText,
              fontSize: 12,
              textAlign: isFa ? 'right' : 'left',
            }}
          >
            {isFa
              ? 'حس‌و‌حال، یادداشت، شمارش معکوس و کارهای مشترک'
              : 'Moods, sticky note, countdowns & shared moments'}
          </Text>
        </View>
        {saving ? <ActivityIndicator size="small" color={theme.colors.primaryAccent} /> : null}
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Together Status + One-Tap Nudge */}
        <SurfaceCard elevated>
          <View style={[styles.rowBetween, isFa && { flexDirection: 'row-reverse' }]}>
            <View style={{ flex: 1, gap: 4 }}>
              <View style={[styles.row, isFa && { flexDirection: 'row-reverse' }]}>
                <Heart size={16} color={theme.colors.primaryAccent} fill={theme.colors.primaryAccent} />
                <Text
                  style={{
                    color: theme.colors.primaryText,
                    fontSize: 16,
                    fontFamily: fontForLang(language, 'bold'),
                  }}
                >
                  {translateTogetherState(togetherState, language)}
                </Text>
              </View>
              <Text
                style={{
                  color: theme.colors.secondaryText,
                  fontSize: 12.5,
                  textAlign: isFa ? 'right' : 'left',
                }}
              >
                {togetherDistanceMeters !== null
                  ? togetherDistanceMeters < 1000
                    ? isFa
                      ? `حدود ${togetherDistanceMeters} متر فاصله`
                      : `About ${togetherDistanceMeters} m apart`
                    : isFa
                      ? `حدود ${(togetherDistanceMeters / 1000).toFixed(1)} کیلومتر فاصله`
                      : `About ${(togetherDistanceMeters / 1000).toFixed(1)} km apart`
                  : isPaired
                    ? isFa
                      ? 'برای محاسبه فاصله نیاز به موقعیت تازه هر دو دستگاه است.'
                      : 'Waiting for fresh location fixes from both devices.'
                    : isFa
                      ? 'ابتدا از تنظیمات به همسفر خود متصل شوید.'
                      : 'Connect with your partner in Settings to unlock shared moments.'}
              </Text>
            </View>
            <SnappyPressable
              onPress={onPoke}
              style={[styles.nudgeBtn, { backgroundColor: theme.colors.primaryAccent }]}
            >
              <Send size={14} color="#13111C" />
              <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 12.5 }}>
                {isFa ? 'به یادتم' : 'Miss You'}
              </Text>
            </SnappyPressable>
          </View>

          {pokeFeedback ? (
            <Text style={{ color: theme.colors.success, fontSize: 12, marginTop: 10 }}>
              {pokeFeedback}
            </Text>
          ) : null}

          <View style={[styles.divider, { backgroundColor: theme.colors.border, marginVertical: 14 }]} />

          {/* Proximity Alert Controls */}
          <View style={[styles.rowBetween, isFa && { flexDirection: 'row-reverse' }]}>
            <Text
              style={{
                color: theme.colors.primaryText,
                fontSize: 13.5,
                fontFamily: fontForLang(language, 'semibold'),
              }}
            >
              {isFa ? 'هشدار نزدیک شدن' : 'Proximity Alert'}
            </Text>
            <Switch
              value={proximityEnabled}
              onValueChange={(v) => onUpdateProximity({ enabled: v })}
            />
          </View>
          <View style={[styles.chipRow, { marginTop: 8 }]}>
            {[250, 500, 1000, 2000].map((rm) => {
              const active = proximityRadiusMeters === rm;
              return (
                <Pressable
                  key={rm}
                  onPress={() => onUpdateProximity({ radiusMeters: rm })}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? theme.colors.accentSubtle
                        : theme.colors.elevatedSurface,
                      borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: active ? theme.colors.primaryAccent : theme.colors.secondaryText,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {rm < 1000 ? `${rm} m` : `${rm / 1000} km`}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Mood Picker */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Sparkles size={16} color={theme.colors.champagne} />
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') },
              ]}
            >
              {isFa ? 'حال و وضعیت سریع' : 'Quick Mood (4h)'}
            </Text>
          </View>
          {partner.moodEmoji || partner.moodText ? (
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12, marginBottom: 8 }}>
              {isFa ? `${partner.name}: ` : `${partner.name}: `}
              {[partner.moodEmoji, partner.moodText].filter(Boolean).join(' ')}
            </Text>
          ) : null}
          <TextInput
            value={moodText}
            onChangeText={setMoodText}
            placeholder={isFa ? 'یادداشت کوتاه (اختیاری)' : 'Short note (optional)'}
            placeholderTextColor={theme.colors.muted}
            style={[
              styles.input,
              {
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                color: theme.colors.primaryText,
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          />
          <View style={[styles.chipRow, { marginTop: 10 }]}>
            {MOODS.map((m) => {
              const active = selectedEmoji === m.emoji;
              return (
                <Pressable
                  key={m.en}
                  onPress={() => onSaveMood(m.emoji, isFa ? m.fa : m.en)}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: active
                        ? theme.colors.accentSubtle
                        : theme.colors.elevatedSurface,
                      borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={{ color: theme.colors.primaryText, fontSize: 12.5 }}>
                    {m.emoji} {isFa ? m.fa : m.en}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Shared Sticky Note */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <StickyNote size={16} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') },
              ]}
            >
              {isFa ? 'یادداشت مشترک (روی ویجت هم می‌آید)' : 'Shared Sticky Note'}
            </Text>
          </View>
          <TextInput
            value={noteDraft}
            onChangeText={setNoteDraft}
            multiline
            maxLength={280}
            placeholder={
              isFa
                ? 'مثلاً: یادت نره نان بخری...'
                : 'e.g. Dinner at 8, pick up milk...'
            }
            placeholderTextColor={theme.colors.muted}
            style={[
              styles.input,
              {
                minHeight: 74,
                textAlignVertical: 'top',
                backgroundColor: theme.colors.elevatedSurface,
                borderColor: theme.colors.border,
                color: theme.colors.primaryText,
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          />
          <View style={[styles.rowBetween, { marginTop: 10 }, isFa && { flexDirection: 'row-reverse' }]}>
            <Text style={{ color: theme.colors.muted, fontSize: 11.5 }}>
              {stickyNote?.updatedAt
                ? `${isFa ? 'به‌روزرسانی: ' : 'Updated '}${formatRelativeTime(stickyNote.updatedAt, Date.now(), language)}`
                : ''}
            </Text>
            <SnappyPressable
              onPress={onSaveNote}
              style={[styles.saveBtn, { backgroundColor: theme.colors.primaryAccent }]}
            >
              <Check size={14} color="#13111C" />
              <Text style={{ color: '#13111C', fontWeight: '700', fontSize: 12.5 }}>
                {isFa ? 'ذخیره' : 'Save Note'}
              </Text>
            </SnappyPressable>
          </View>
        </SurfaceCard>

        {/* Shared Checklist */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <CheckSquare size={16} color={theme.colors.secondaryAccent} />
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') },
              ]}
            >
              {isFa ? 'لیست مشترک' : 'Shared Checklist'}
            </Text>
          </View>
          <View style={[styles.row, { gap: 8 }, isFa && { flexDirection: 'row-reverse' }]}>
            <TextInput
              value={newTask}
              onChangeText={setNewTask}
              placeholder={isFa ? 'افزودن مورد جدید...' : 'Add an item...'}
              placeholderTextColor={theme.colors.muted}
              style={[
                styles.input,
                {
                  flex: 1,
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                  color: theme.colors.primaryText,
                  textAlign: isFa ? 'right' : 'left',
                },
              ]}
            />
            <SnappyPressable
              onPress={onAddChecklist}
              style={[styles.iconAdd, { backgroundColor: theme.colors.secondaryAccent }]}
            >
              <Plus size={18} color="#13111C" />
            </SnappyPressable>
          </View>
          <View style={{ gap: 8, marginTop: 10 }}>
            {checklist.length === 0 ? (
              <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
                {isFa ? 'هنوز موردی ثبت نشده است.' : 'Nothing on your list yet.'}
              </Text>
            ) : (
              checklist.map((item) => (
                <View
                  key={item.id}
                  style={[
                    styles.itemRow,
                    {
                      backgroundColor: theme.colors.elevatedSurface,
                      borderColor: theme.colors.border,
                    },
                    isFa && { flexDirection: 'row-reverse' },
                  ]}
                >
                  <Pressable
                    onPress={() => onToggleTask(item.id, !item.completed)}
                    style={[
                      styles.checkBox,
                      {
                        borderColor: item.completed
                          ? theme.colors.success
                          : theme.colors.muted,
                        backgroundColor: item.completed
                          ? theme.colors.success
                          : 'transparent',
                      },
                    ]}
                  >
                    {item.completed ? <Check size={12} color="#13111C" /> : null}
                  </Pressable>
                  <Text
                    style={{
                      flex: 1,
                      color: item.completed
                        ? theme.colors.muted
                        : theme.colors.primaryText,
                      textDecorationLine: item.completed ? 'line-through' : 'none',
                      fontSize: 13.5,
                      textAlign: isFa ? 'right' : 'left',
                    }}
                  >
                    {item.text}
                  </Text>
                  <Pressable onPress={() => onDeleteTask(item.id)} hitSlop={8}>
                    <Trash2 size={15} color={theme.colors.muted} />
                  </Pressable>
                </View>
              ))
            )}
          </View>
        </SurfaceCard>

        {/* Shared Countdowns */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <CalendarHeart size={16} color={theme.colors.primaryAccent} />
            <Text
              style={[
                styles.sectionTitle,
                { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') },
              ]}
            >
              {isFa ? 'شمارش معکوس' : 'Shared Countdowns'}
            </Text>
          </View>
          <View style={{ gap: 8 }}>
            <TextInput
              value={cdTitle}
              onChangeText={setCdTitle}
              placeholder={isFa ? 'عنوان (مثلاً سفر شمال)' : 'Event (e.g. Weekend trip)'}
              placeholderTextColor={theme.colors.muted}
              style={[
                styles.input,
                {
                  backgroundColor: theme.colors.elevatedSurface,
                  borderColor: theme.colors.border,
                  color: theme.colors.primaryText,
                  textAlign: isFa ? 'right' : 'left',
                },
              ]}
            />
            <View style={[styles.row, { gap: 8 }, isFa && { flexDirection: 'row-reverse' }]}>
              <TextInput
                value={cdDate}
                onChangeText={setCdDate}
                placeholder="YYYY-MM-DD"
                placeholderTextColor={theme.colors.muted}
                style={[
                  styles.input,
                  {
                    flex: 1,
                    backgroundColor: theme.colors.elevatedSurface,
                    borderColor: theme.colors.border,
                    color: theme.colors.primaryText,
                  },
                ]}
              />
              <SnappyPressable
                onPress={onAddCountdown}
                style={[styles.saveBtn, { backgroundColor: theme.colors.primaryAccent }]}
              >
                <Plus size={14} color="#13111C" />
                <Text style={{ color: '#13111C', fontWeight: '700', fontSize: 12.5 }}>
                  {isFa ? 'افزودن' : 'Add'}
                </Text>
              </SnappyPressable>
            </View>
          </View>
          <View style={{ gap: 8, marginTop: 10 }}>
            {countdowns.map((cd) => {
              const daysLeft = Math.ceil((Date.parse(cd.targetAt) - Date.now()) / 86_400_000);
              return (
                <View
                  key={cd.id}
                  style={[
                    styles.itemRow,
                    {
                      backgroundColor: theme.colors.elevatedSurface,
                      borderColor: theme.colors.border,
                    },
                    isFa && { flexDirection: 'row-reverse' },
                  ]}
                >
                  <Text style={{ fontSize: 18 }}>{cd.emoji}</Text>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, fontWeight: '700' }}>
                      {cd.title}
                    </Text>
                    <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }}>
                      {daysLeft >= 0
                        ? isFa
                          ? `${daysLeft} روز مانده`
                          : `${daysLeft} days left`
                        : isFa
                          ? `${Math.abs(daysLeft)} روز گذشته`
                          : `${Math.abs(daysLeft)} days ago`}
                    </Text>
                  </View>
                  <Pressable onPress={() => onDeleteCountdown(cd.id)} hitSlop={8}>
                    <Trash2 size={15} color={theme.colors.muted} />
                  </Pressable>
                </View>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Honest Activity Recap (Computed strictly from measured timelineEntries) */}
        <SurfaceCard>
          <Text
            style={[
              styles.sectionTitle,
              {
                color: theme.colors.primaryText,
                fontFamily: fontForLang(language, 'bold'),
                marginBottom: 8,
                textAlign: isFa ? 'right' : 'left',
              },
            ]}
          >
            {isFa ? 'خلاصه فعالیت‌های ثبت‌شده' : 'Recorded Recap'}
          </Text>
          <View style={styles.statsGrid}>
            <View style={[styles.statBox, { backgroundColor: theme.colors.elevatedSurface }]}>
              <Text style={[styles.statNum, { color: theme.colors.primaryAccent }]}>
                {recap.trips}
              </Text>
              <Text style={[styles.statLbl, { color: theme.colors.secondaryText }]}>
                {isFa ? 'سفرها' : 'Trips'}
              </Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: theme.colors.elevatedSurface }]}>
              <Text style={[styles.statNum, { color: theme.colors.secondaryAccent }]}>
                {recap.totalKm} km
              </Text>
              <Text style={[styles.statLbl, { color: theme.colors.secondaryText }]}>
                {isFa ? 'مسافت' : 'Distance'}
              </Text>
            </View>
            <View style={[styles.statBox, { backgroundColor: theme.colors.elevatedSurface }]}>
              <Text style={[styles.statNum, { color: theme.colors.champagne }]}>
                {recap.travelMin > 0 ? formatDurationMinutes(recap.travelMin, language) : '—'}
              </Text>
              <Text style={[styles.statLbl, { color: theme.colors.secondaryText }]}>
                {isFa ? 'زمان سفر' : 'Moving'}
              </Text>
            </View>
          </View>
          <Text style={{ color: theme.colors.muted, fontSize: 11, marginTop: 8, textAlign: isFa ? 'right' : 'left' }}>
            {isFa
              ? 'فقط بر اساس داده‌های ثبت‌شده واقعی محاسبه می‌شود.'
              : 'Calculated strictly from recorded location history (no estimates invented).'}
          </Text>
        </SurfaceCard>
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
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 22, lineHeight: 28 },
  content: { padding: 16, gap: 14, paddingBottom: 60 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { fontSize: 15 },
  divider: { height: StyleSheet.hairlineWidth },
  nudgeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  iconAdd: {
    width: 42,
    height: 42,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13.5,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  checkBox: {
    width: 20,
    height: 20,
    borderRadius: 6,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statsGrid: { flexDirection: 'row', gap: 8 },
  statBox: {
    flex: 1,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 10,
    alignItems: 'center',
    gap: 4,
  },
  statNum: { fontSize: 16, fontWeight: '800' },
  statLbl: { fontSize: 11.5 },
});
