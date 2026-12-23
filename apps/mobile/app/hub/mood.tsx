import React, { useState } from 'react';
import {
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
import { ArrowLeft, BellRing, Send, Sparkles } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { fontForLang } from '../../src/i18n/translations';
import {
  apiSendPoke,
  apiUpdateMood,
  apiUpdateProximity,
} from '../../src/services/apiClient';

const MOODS = [
  { emoji: '😊', en: 'Happy', fa: 'خوشحال' },
  { emoji: '❤️', en: 'Missing you', fa: 'دلتنگتم' },
  { emoji: '💼', en: 'Busy', fa: 'سرگرم کار' },
  { emoji: '😴', en: 'Tired', fa: 'خسته' },
  { emoji: '🚗', en: 'On my way', fa: 'تو راهم' },
  { emoji: '☕', en: 'Coffee time', fa: 'استراحت' },
  { emoji: '🏠', en: 'Cozy at home', fa: 'تو خونه' },
  { emoji: '🎧', en: 'Listening', fa: 'موسیقی' },
];

export default function MoodScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const partner = useAppStore((s) => s.partner);
  const proximityEnabled = useAppStore((s) => s.proximityEnabled);
  const proximityRadiusMeters = useAppStore((s) => s.proximityRadiusMeters);
  const setProximityLocal = useAppStore((s) => s.setProximityLocal);

  const [emoji, setEmoji] = useState('😊');
  const [note, setNote] = useState('');
  const [ttlHours, setTtlHours] = useState(4);
  const [status, setStatus] = useState<string | null>(null);

  const onApplyMood = async (em: string, fallback: string) => {
    setEmoji(em);
    if (!accessToken || !serverBaseUrl) return;
    await apiUpdateMood(serverBaseUrl, accessToken, {
      emoji: em,
      text: note.trim() || fallback,
      ttlHours,
    });
    useAppStore.getState().updateSelfProfile({
      moodEmoji: em,
      moodText: note.trim() || fallback,
      moodExpiresAt: new Date(Date.now() + ttlHours * 3_600_000).toISOString(),
    });
    setStatus(isFa ? `حال شما برای ${ttlHours} ساعت به اشتراک گذاشته شد.` : `Mood shared for ${ttlHours}h & synced to Mood Widget.`);
  };

  const onPoke = async () => {
    if (!accessToken || !serverBaseUrl) return;
    const res = await apiSendPoke(serverBaseUrl, accessToken, note.trim() || (isFa ? 'به یادتم ❤️' : 'Thinking of you ❤️'));
    setStatus(res.ok ? (isFa ? 'یادآوری ارسال شد!' : 'Gentle nudge sent!') : res.error || 'Wait a moment');
  };

  const onProx = async (patch: { enabled?: boolean; radiusMeters?: number }) => {
    setProximityLocal(patch);
    if (!accessToken || !serverBaseUrl) return;
    await apiUpdateProximity(serverBaseUrl, accessToken, patch).catch(() => {});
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
            {isFa ? 'حس‌و‌حال و یادآوری' : 'Mood & Proximity'}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, textAlign: isFa ? 'right' : 'left' }}>
            {isFa
              ? 'حس‌و‌حال پس از مدت انتخابی خودکار پاک می‌شود و به ویجت ارسال می‌شود.'
              : 'Auto-expires cleanly and appears on the Mood Widget & Map sheet.'}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {partner.moodEmoji || partner.moodText ? (
          <SurfaceCard elevated>
            <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>
              {isFa ? `حال فعلی ${partner.name}` : `${partner.name}'s current mood`}
            </Text>
            <Text style={{ color: theme.colors.primaryText, fontSize: 22, marginTop: 4, fontWeight: '700' }}>
              {partner.moodEmoji} {partner.moodText}
            </Text>
          </SurfaceCard>
        ) : null}

        <SurfaceCard>
          <View style={styles.sectionHead}>
            <Sparkles size={16} color={theme.colors.champagne} />
            <Text style={{ color: theme.colors.primaryText, fontSize: 15, fontFamily: fontForLang(language, 'bold') }}>
              {isFa ? 'حال الان شما چطوره؟' : 'How are you feeling?'}
            </Text>
          </View>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder={isFa ? 'یادداشت کوتاه اختیاری…' : 'Optional short note…'}
            placeholderTextColor={theme.colors.muted}
            style={[styles.input, { color: theme.colors.primaryText, backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border, textAlign: isFa ? 'right' : 'left' }]}
          />
          <View style={styles.ttlRow}>
            {[1, 4, 12, 24].map((h) => (
              <Pressable
                key={h}
                onPress={() => setTtlHours(h)}
                style={[
                  styles.ttlChip,
                  {
                    backgroundColor: ttlHours === h ? theme.colors.champagneSubtle : theme.colors.elevatedSurface,
                    borderColor: ttlHours === h ? theme.colors.champagne : theme.colors.border,
                  },
                ]}
              >
                <Text style={{ color: ttlHours === h ? theme.colors.champagne : theme.colors.secondaryText, fontSize: 12, fontWeight: '700' }}>
                  {h}h
                </Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.grid}>
            {MOODS.map((m) => {
              const active = emoji === m.emoji;
              return (
                <SnappyPressable
                  key={m.en}
                  onPress={() => onApplyMood(m.emoji, isFa ? m.fa : m.en)}
                  style={[
                    styles.moodCard,
                    {
                      backgroundColor: active ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                      borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                    },
                  ]}
                >
                  <Text style={{ fontSize: 26 }}>{m.emoji}</Text>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 12.5, fontWeight: '600' }}>
                    {isFa ? m.fa : m.en}
                  </Text>
                </SnappyPressable>
              );
            })}
          </View>
          <SnappyPressable onPress={onPoke} style={[styles.nudgeBtn, { backgroundColor: theme.colors.primaryAccent }]}>
            <Send size={15} color="#13111C" />
            <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 13.5 }}>
              {isFa ? 'ارسال یادآوری «به یادتم»' : 'Send "Miss You" Nudge'}
            </Text>
          </SnappyPressable>
        </SurfaceCard>

        <SurfaceCard>
          <View style={styles.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
              <BellRing size={16} color={theme.colors.primaryAccent} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: theme.colors.primaryText, fontSize: 14.5, fontWeight: '700' }}>
                  {isFa ? 'هشدار نزدیک شدن' : 'Proximity Alert'}
                </Text>
                <Text style={{ color: theme.colors.secondaryText, fontSize: 11.5 }}>
                  {isFa ? 'وقتی همسفرتان وارد این فاصله شود یک بار خبرتان می‌کنیم.' : 'Sends one alert when your partner comes within this distance.'}
                </Text>
              </View>
            </View>
            <Switch value={proximityEnabled} onValueChange={(v) => onProx({ enabled: v })} />
          </View>
          <View style={[styles.ttlRow, { marginTop: 10 }]}>
            {[250, 500, 1000, 2000].map((rm) => (
              <Pressable
                key={rm}
                onPress={() => onProx({ radiusMeters: rm })}
                style={[
                  styles.ttlChip,
                  {
                    backgroundColor: proximityRadiusMeters === rm ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                    borderColor: proximityRadiusMeters === rm ? theme.colors.primaryAccent : theme.colors.border,
                  },
                ]}
              >
                <Text style={{ color: proximityRadiusMeters === rm ? theme.colors.primaryAccent : theme.colors.secondaryText, fontSize: 12, fontWeight: '700' }}>
                  {rm < 1000 ? `${rm} m` : `${rm / 1000} km`}
                </Text>
              </Pressable>
            ))}
          </View>
        </SurfaceCard>

        {status ? (
          <Text style={{ color: theme.colors.success, fontSize: 12.5, textAlign: 'center', fontWeight: '700' }}>
            {status}
          </Text>
        ) : null}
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
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5 },
  ttlRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  ttlChip: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: 999, borderWidth: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  moodCard: { width: '48.4%', borderRadius: 16, borderWidth: 1.5, paddingVertical: 14, alignItems: 'center', gap: 5 },
  nudgeBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 13, borderRadius: 14, marginTop: 14 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
});
