import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check, Plus, Trash2 } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { fontForLang } from '../../src/i18n/translations';
import {
  apiCreateChecklistItem,
  apiDeleteChecklistItem,
  apiToggleChecklistItem,
} from '../../src/services/apiClient';

const QUICK_ITEMS_EN = ['Bread', 'Coffee', 'Groceries', 'Dinner plan'];
const QUICK_ITEMS_FA = ['نان', 'قهوه', 'خرید خانه', 'برنامه شام'];

export default function ChecklistScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const checklist = useAppStore((s) => s.checklist);
  const setCoupleHubData = useAppStore((s) => s.setCoupleHubData);

  const [draft, setDraft] = useState('');

  const { pending, done, pct } = useMemo(() => {
    const p = checklist.filter((i) => !i.completed);
    const d = checklist.filter((i) => i.completed);
    return {
      pending: p,
      done: d,
      pct: checklist.length > 0 ? Math.round((d.length / checklist.length) * 100) : 0,
    };
  }, [checklist]);

  const onAdd = async (textVal?: string) => {
    const clean = (textVal ?? draft).trim();
    if (!accessToken || !serverBaseUrl || !clean) return;
    const created = await apiCreateChecklistItem(serverBaseUrl, accessToken, clean);
    if (created) {
      if (!textVal) setDraft('');
      setCoupleHubData({ checklist: [created, ...checklist] });
    }
  };

  const onToggle = async (id: string, next: boolean) => {
    if (!accessToken || !serverBaseUrl) return;
    const updated = await apiToggleChecklistItem(serverBaseUrl, accessToken, id, next);
    if (updated) {
      setCoupleHubData({ checklist: checklist.map((it) => (it.id === id ? updated : it)) });
    }
  };

  const onDelete = async (id: string) => {
    if (!accessToken || !serverBaseUrl) return;
    if (await apiDeleteChecklistItem(serverBaseUrl, accessToken, id)) {
      setCoupleHubData({ checklist: checklist.filter((it) => it.id !== id) });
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
            {isFa ? 'لیست مشترک' : 'Shared Checklist'}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, textAlign: isFa ? 'right' : 'left' }}>
            {isFa
              ? 'هر دو نفر هم‌زمان می‌بینید و روی ویجت چک‌لیست نمایش داده می‌شود.'
              : 'Synced live for both of you & shown on the Checklist Widget.'}
          </Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <SurfaceCard>
          <View style={styles.rowBetween}>
            <Text style={{ color: theme.colors.primaryText, fontSize: 13.5, fontWeight: '700' }}>
              {done.length} / {checklist.length} {isFa ? 'انجام شده' : 'completed'}
            </Text>
            <Text style={{ color: theme.colors.secondaryAccent, fontSize: 13, fontWeight: '800' }}>
              {pct}%
            </Text>
          </View>
          <View style={[styles.track, { backgroundColor: theme.colors.elevatedSurface }]}>
            <View style={[styles.fill, { width: `${pct}%`, backgroundColor: theme.colors.secondaryAccent }]} />
          </View>
        </SurfaceCard>

        <SurfaceCard>
          <View style={[styles.row, { gap: 8 }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              onSubmitEditing={() => onAdd()}
              placeholder={isFa ? 'افزودن مورد جدید…' : 'Add an item…'}
              placeholderTextColor={theme.colors.muted}
              style={[styles.input, { flex: 1, color: theme.colors.primaryText, backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border, textAlign: isFa ? 'right' : 'left' }]}
            />
            <SnappyPressable onPress={() => onAdd()} style={[styles.addBtn, { backgroundColor: theme.colors.secondaryAccent }]}>
              <Plus size={19} color="#13111C" />
            </SnappyPressable>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7, marginTop: 10 }}>
            {(isFa ? QUICK_ITEMS_FA : QUICK_ITEMS_EN).map((q) => (
              <Pressable
                key={q}
                onPress={() => onAdd(q)}
                style={[styles.quickChip, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <Text style={{ color: theme.colors.secondaryText, fontSize: 12 }}>+ {q}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </SurfaceCard>

        {pending.map((item) => (
          <View
            key={item.id}
            style={[styles.itemRow, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
          >
            <Pressable
              onPress={() => onToggle(item.id, true)}
              style={[styles.box, { borderColor: theme.colors.secondaryAccent }]}
            />
            <Text style={{ flex: 1, color: theme.colors.primaryText, fontSize: 14, textAlign: isFa ? 'right' : 'left' }}>
              {item.text}
            </Text>
            <Pressable onPress={() => onDelete(item.id)} hitSlop={8}>
              <Trash2 size={15} color={theme.colors.muted} />
            </Pressable>
          </View>
        ))}

        {done.length > 0 ? (
          <>
            <Text style={{ color: theme.colors.muted, fontSize: 11.5, fontWeight: '700', marginTop: 6 }}>
              {isFa ? 'انجام‌شده‌ها' : 'COMPLETED'}
            </Text>
            {done.map((item) => (
              <View
                key={item.id}
                style={[styles.itemRow, { backgroundColor: theme.colors.elevatedSurface, borderColor: theme.colors.border }]}
              >
                <Pressable
                  onPress={() => onToggle(item.id, false)}
                  style={[styles.box, { borderColor: theme.colors.success, backgroundColor: theme.colors.success }]}
                >
                  <Check size={12} color="#13111C" />
                </Pressable>
                <Text style={{ flex: 1, color: theme.colors.muted, textDecorationLine: 'line-through', fontSize: 14, textAlign: isFa ? 'right' : 'left' }}>
                  {item.text}
                </Text>
                <Pressable onPress={() => onDelete(item.id)} hitSlop={8}>
                  <Trash2 size={15} color={theme.colors.muted} />
                </Pressable>
              </View>
            ))}
          </>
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
  content: { padding: 16, gap: 10, paddingBottom: 48 },
  row: { flexDirection: 'row', alignItems: 'center' },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  track: { height: 7, borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 13.5 },
  addBtn: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  quickChip: { paddingHorizontal: 11, paddingVertical: 6, borderRadius: 999, borderWidth: 1 },
  itemRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: 15, borderWidth: 1 },
  box: { width: 22, height: 22, borderRadius: 7, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
