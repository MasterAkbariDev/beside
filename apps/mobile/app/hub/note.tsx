import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ArrowLeft, Check, Palette, PenTool, Sparkles, Type } from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SurfaceCard } from '../../src/components/SurfaceCard';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { fontForLang } from '../../src/i18n/translations';
import { DrawingCanvas, DrawingPreview } from '../../src/features/hub/DrawingCanvas';
import {
  getNoteColor,
  getNoteFont,
  NOTE_COLORS,
  NOTE_FONTS,
} from '../../src/features/hub/noteStyles';
import {
  apiPutStickyNote,
  NoteFontStyle,
  NoteThemeColor,
} from '../../src/services/apiClient';

export default function FancyNoteScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const stickyNote = useAppStore((s) => s.stickyNote);
  const setCoupleHubData = useAppStore((s) => s.setCoupleHubData);

  const [text, setText] = useState(stickyNote?.text ?? '');
  const [fontStyle, setFontStyle] = useState<NoteFontStyle>(stickyNote?.fontStyle ?? 'love');
  const [themeColor, setThemeColor] = useState<NoteThemeColor>(stickyNote?.themeColor ?? 'rose');
  const [drawingJson, setDrawingJson] = useState<string>(stickyNote?.drawingJson ?? '');
  const [mode, setMode] = useState<'write' | 'draw'>('write');
  const [isDrawing, setIsDrawing] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (stickyNote) {
      setText(stickyNote.text ?? '');
      if (stickyNote.fontStyle) setFontStyle(stickyNote.fontStyle);
      if (stickyNote.themeColor) setThemeColor(stickyNote.themeColor);
      if (stickyNote.drawingJson !== undefined) setDrawingJson(stickyNote.drawingJson ?? '');
    }
  }, [stickyNote?.updatedAt]);

  const activeFont = getNoteFont(fontStyle);
  const activeColor = getNoteColor(themeColor);

  const onSave = async () => {
    if (!accessToken || !serverBaseUrl) return;
    const saved = await apiPutStickyNote(
      serverBaseUrl,
      accessToken,
      text.trim(),
      fontStyle,
      themeColor,
      drawingJson,
    );
    if (saved) {
      setCoupleHubData({ stickyNote: saved });
      setSavedMsg(isFa ? 'یادداشت ذخیره و روی ویجت به‌روز شد!' : 'Saved & updated on your home widget!');
      setTimeout(() => setSavedMsg(null), 2600);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior="padding"
      style={[
        styles.container,
        { backgroundColor: theme.colors.background, paddingTop: insets.top + 8 },
      ]}
    >
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
        >
          <ArrowLeft size={18} color={theme.colors.primaryText} />
        </SnappyPressable>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold'), textAlign: isFa ? 'right' : 'left' }]}>
            {isFa ? 'یادداشت فانتزی' : 'Fancy Sticky Note'}
          </Text>
          <Text style={{ color: theme.colors.secondaryText, fontSize: 12, textAlign: isFa ? 'right' : 'left' }}>
            {isFa
              ? 'فونت و رنگ دلخواه را انتخاب کنید تا روی ویجت نمایش داده شود.'
              : 'Pick a font & color — syncs live to your partner & home widget.'}
          </Text>
        </View>
      </View>

      <ScrollView
        scrollEnabled={!isDrawing}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
      >
        {/* Write | Draw Mode Switcher */}
        <View
          style={[
            styles.modeBar,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          <Pressable
            onPress={() => setMode('write')}
            style={[
              styles.modeBtn,
              mode === 'write' && { backgroundColor: theme.colors.accentSubtle },
            ]}
          >
            <Type size={15} color={mode === 'write' ? theme.colors.primaryAccent : theme.colors.secondaryText} />
            <Text style={{ color: mode === 'write' ? theme.colors.primaryAccent : theme.colors.secondaryText, fontWeight: '700', fontSize: 13 }}>
              {isFa ? 'نوشتن' : 'Write'}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => setMode('draw')}
            style={[
              styles.modeBtn,
              mode === 'draw' && { backgroundColor: theme.colors.accentSubtle },
            ]}
          >
            <PenTool size={15} color={mode === 'draw' ? theme.colors.primaryAccent : theme.colors.secondaryText} />
            <Text style={{ color: mode === 'draw' ? theme.colors.primaryAccent : theme.colors.secondaryText, fontWeight: '700', fontSize: 13 }}>
              {isFa ? 'نقاشی' : 'Draw'}
            </Text>
          </Pressable>
        </View>

        {/* Live Styled Card Preview (matches the Android Note Widget) */}
        <View
          style={[
            styles.previewCard,
            {
              backgroundColor: activeColor.bg,
              borderColor: activeColor.border,
            },
          ]}
        >
          <View style={styles.previewHead}>
            <Sparkles size={14} color={activeColor.accent} />
            <Text style={{ color: activeColor.accent, fontSize: 11, fontWeight: '800', letterSpacing: 1 }}>
              {isFa ? 'پیش‌نمایش ویجت' : 'WIDGET PREVIEW'}
            </Text>
          </View>
          {mode === 'write' ? (
            <>
              <TextInput
                value={text}
                onChangeText={setText}
                multiline
                maxLength={280}
                placeholder={
                  isFa
                    ? 'یه یادداشت شیرین برای همسفرت بنویس…'
                    : 'Write something sweet for your partner…'
                }
                placeholderTextColor={activeColor.accent + '99'}
                style={{
                  color: activeColor.text,
                  fontSize: 22,
                  lineHeight: 31,
                  minHeight: 88,
                  textAlignVertical: 'top',
                  fontFamily: activeFont.fontFamily,
                  fontStyle: activeFont.fontStyle,
                  letterSpacing: activeFont.letterSpacing,
                  textAlign: isFa ? 'right' : 'left',
                  marginTop: 8,
                }}
              />
              {drawingJson ? (
                <DrawingPreview drawingJson={drawingJson} height={74} style={{ marginTop: 6 }} />
              ) : null}
              <Text style={{ color: activeColor.accent, fontSize: 11, textAlign: 'right' }}>
                {text.length} / 280
              </Text>
            </>
          ) : (
            <View style={{ marginTop: 10 }}>
              <DrawingCanvas
                value={drawingJson}
                onChange={setDrawingJson}
                backgroundColor={activeColor.bg}
                borderColor={activeColor.border}
                accentColor={activeColor.accent}
                textColor={activeColor.text}
                mutedColor={activeColor.accent + 'AA'}
                isFa={isFa}
                onDrawingActiveChange={setIsDrawing}
              />
            </View>
          )}
        </View>

        {/* Font Picker */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Type size={16} color={theme.colors.primaryAccent} />
            <Text style={[styles.sectionTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') }]}>
              {isFa ? 'سبک فونت' : 'Font Style'}
            </Text>
          </View>
          <View style={styles.fontGrid}>
            {NOTE_FONTS.map((f) => {
              const active = fontStyle === f.id;
              return (
                <SnappyPressable
                  key={f.id}
                  onPress={() => setFontStyle(f.id)}
                  style={[
                    styles.fontCard,
                    {
                      backgroundColor: active ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                      borderColor: active ? theme.colors.primaryAccent : theme.colors.border,
                    },
                  ]}
                >
                  <Text
                    style={{
                      color: theme.colors.primaryText,
                      fontSize: 20,
                      fontFamily: f.fontFamily,
                      fontStyle: f.fontStyle,
                      letterSpacing: f.letterSpacing,
                    }}
                  >
                    {isFa ? 'عزیزم' : 'Beside'}
                  </Text>
                  <Text style={{ color: active ? theme.colors.primaryAccent : theme.colors.secondaryText, fontSize: 12, fontWeight: '700' }}>
                    {isFa ? f.labelFa : f.labelEn}
                  </Text>
                  <Text style={{ color: theme.colors.muted, fontSize: 10.5 }}>
                    {isFa ? f.hintFa : f.hintEn}
                  </Text>
                </SnappyPressable>
              );
            })}
          </View>
        </SurfaceCard>

        {/* Color Theme Picker */}
        <SurfaceCard>
          <View style={[styles.sectionHead, isFa && { flexDirection: 'row-reverse' }]}>
            <Palette size={16} color={theme.colors.champagne} />
            <Text style={[styles.sectionTitle, { color: theme.colors.primaryText, fontFamily: fontForLang(language, 'bold') }]}>
              {isFa ? 'رنگ کارت و ویجت' : 'Card & Widget Color'}
            </Text>
          </View>
          <View style={styles.colorRow}>
            {NOTE_COLORS.map((c) => {
              const active = themeColor === c.id;
              return (
                <Pressable
                  key={c.id}
                  onPress={() => setThemeColor(c.id)}
                  style={[
                    styles.colorSwatch,
                    {
                      backgroundColor: c.bg,
                      borderColor: active ? c.border : theme.colors.border,
                      borderWidth: active ? 2.5 : 1,
                    },
                  ]}
                >
                  <View style={[styles.dot, { backgroundColor: c.accent }]} />
                  <Text style={{ color: c.text, fontSize: 11.5, fontWeight: '700' }}>
                    {isFa ? c.labelFa : c.labelEn}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SurfaceCard>

        {savedMsg ? (
          <Text style={{ color: theme.colors.success, fontSize: 13, textAlign: 'center', fontWeight: '700' }}>
            {savedMsg}
          </Text>
        ) : null}

        <SnappyPressable
          onPress={onSave}
          style={[styles.saveBtn, { backgroundColor: theme.colors.primaryAccent }]}
        >
          <Check size={17} color="#13111C" />
          <Text style={{ color: '#13111C', fontSize: 15, fontWeight: '800' }}>
            {isFa ? 'ذخیره و ارسال به ویجت' : 'Save & Update Widget'}
          </Text>
        </SnappyPressable>
      </ScrollView>
    </KeyboardAvoidingView>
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
  title: { fontSize: 21, lineHeight: 27 },
  modeBar: {
    flexDirection: 'row',
    borderRadius: 14,
    borderWidth: 1,
    padding: 4,
    gap: 6,
  },
  modeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingVertical: 9,
    borderRadius: 10,
  },
  content: { padding: 16, gap: 14, paddingBottom: 48 },
  previewCard: {
    borderRadius: 24,
    borderWidth: 2,
    padding: 20,
    minHeight: 190,
  },
  previewHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 },
  sectionTitle: { fontSize: 15 },
  fontGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  fontCard: {
    width: '48.4%',
    borderRadius: 16,
    borderWidth: 1.5,
    padding: 13,
    gap: 3,
  },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  colorSwatch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 14,
  },
  dot: { width: 12, height: 12, borderRadius: 6 },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 15,
    borderRadius: 16,
  },
});
