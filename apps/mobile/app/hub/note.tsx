import React, { useEffect, useState } from 'react';
import {
  Keyboard,
  KeyboardAvoidingView,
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
import {
  ArrowLeft,
  Brush,
  Check,
  Eraser,
  Highlighter,
  Maximize2,
  Minimize2,
  Palette,
  PenTool,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
} from 'lucide-react-native';
import { useTheme } from '../../src/theme/ThemeProvider';
import { useAppStore } from '../../src/stores/useAppStore';
import { SnappyPressable } from '../../src/components/SnappyPressable';
import { fontForLang } from '../../src/i18n/translations';
import {
  getNoteColor,
  getNoteFont,
  NOTE_COLORS,
  NOTE_FONTS,
} from '../../src/features/hub/noteStyles';
import { DrawingCanvas } from '../../src/features/hub/DrawingCanvas';
import {
  BRUSH_SIZES,
  createStampStroke,
  DRAWING_COLORS,
  DrawingTool,
  MAX_STROKES,
  parseDrawingJson,
  serializeDrawing,
  STAMP_PRESETS,
  StampPreset,
} from '../../src/features/hub/drawingUtils';
import {
  apiPutStickyNote,
  NoteFontStyle,
  NoteThemeColor,
} from '../../src/services/apiClient';

type StudioTab = 'brush' | 'stamps' | 'style';

export default function FancyNoteScreen() {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const language = useAppStore((s) => s.language);
  const isFa = language === 'fa';
  const serverBaseUrl = useAppStore((s) => s.serverBaseUrl);
  const accessToken = useAppStore((s) => s.authAccessToken);
  const authUserId = useAppStore((s) => s.authUserId);
  const selfProfile = useAppStore((s) => s.selfProfile);
  const partner = useAppStore((s) => s.partner);
  const stickyNote = useAppStore((s) => s.stickyNote);
  const setCoupleHubData = useAppStore((s) => s.setCoupleHubData);

  const [text, setText] = useState(stickyNote?.text ?? '');
  const [fontStyle, setFontStyle] = useState<NoteFontStyle>(stickyNote?.fontStyle ?? 'love');
  const [themeColor, setThemeColor] = useState<NoteThemeColor>(stickyNote?.themeColor ?? 'rose');
  const [drawingJson, setDrawingJson] = useState<string>(stickyNote?.drawingJson ?? '');

  // Creative studio tool state
  const [tool, setTool] = useState<DrawingTool>('pen');
  const [brushColor, setBrushColor] = useState<string>(DRAWING_COLORS[0]);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1]);
  const [studioTab, setStudioTab] = useState<StudioTab>('brush');
  const [expanded, setExpanded] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [stampCount, setStampCount] = useState(0);
  const [composingReply, setComposingReply] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (stickyNote && !composingReply) {
      setText(stickyNote.text ?? '');
      if (stickyNote.fontStyle) setFontStyle(stickyNote.fontStyle);
      if (stickyNote.themeColor) setThemeColor(stickyNote.themeColor);
      if (stickyNote.drawingJson !== undefined) setDrawingJson(stickyNote.drawingJson ?? '');
    }
  }, [stickyNote?.updatedAt, composingReply]);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const s1 = Keyboard.addListener(showEvt, () => setKeyboardVisible(true));
    const s2 = Keyboard.addListener(hideEvt, () => setKeyboardVisible(false));
    return () => {
      s1.remove();
      s2.remove();
    };
  }, []);

  const activeFont = getNoteFont(fontStyle);
  const activeColor = getNoteColor(themeColor);
  const strokesCount = parseDrawingJson(drawingJson).length;

  // Only treat as self-authored when updatedBy explicitly matches your user ID (or you started a fresh note).
  const isViewingPartnerNote = Boolean(
    !composingReply &&
      stickyNote?.updatedBy &&
      authUserId &&
      stickyNote.updatedBy !== authUserId &&
      (stickyNote.text?.trim() || stickyNote.drawingJson),
  );
  const isFromSelf = !isViewingPartnerNote;
  const authorLabel = isFromSelf
    ? isFa
      ? 'یادداشت شما'
      : 'YOU WROTE'
    : isFa
      ? `♥ از ${partner.name}`
      : `♥ FROM ${partner.name.toUpperCase().slice(0, 12)}`;
  const authorInitial = isFromSelf
    ? selfProfile.initials || (selfProfile.name || 'Y').slice(0, 1).toUpperCase()
    : partner.initials || (partner.name || 'P').slice(0, 1).toUpperCase();

  const startMyNewNote = () => {
    setComposingReply(true);
    setText('');
    setDrawingJson('');
    setUndoStack([]);
    setRedoStack([]);
    setThemeColor('ocean');
  };

  const handleCommitStroke = (prevJson: string, _nextJson: string) => {
    setUndoStack((prev) => [...prev.slice(-29), prevJson]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, drawingJson]);
    setUndoStack((u) => u.slice(0, -1));
    setDrawingJson(previous);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, drawingJson]);
    setRedoStack((r) => r.slice(0, -1));
    setDrawingJson(next);
  };

  const handleClear = () => {
    if (!drawingJson) return;
    setUndoStack((u) => [...u.slice(-29), drawingJson]);
    setRedoStack([]);
    setDrawingJson('');
  };

  const handleAddStamp = (id: StampPreset['id']) => {
    const current = parseDrawingJson(drawingJson);
    if (current.length >= MAX_STROKES) return;
    const stamp = createStampStroke(id, brushColor, 3.8, stampCount);
    if (!stamp) return;
    setStampCount((n) => n + 1);
    setUndoStack((u) => [...u.slice(-29), drawingJson]);
    setRedoStack([]);
    setDrawingJson(serializeDrawing([...current, stamp]));
  };

  const onSave = async () => {
    if (saving || !accessToken || !serverBaseUrl) return;
    setSaving(true);
    try {
      const saved = await apiPutStickyNote(
        serverBaseUrl,
        accessToken,
        text.trim(),
        fontStyle,
        themeColor,
        drawingJson,
      );
      if (saved) {
        setComposingReply(false);
        setCoupleHubData({ stickyNote: saved });
        setSavedMsg(isFa ? 'ذخیره و روی ویجت ارسال شد!' : 'Saved & updated on widget!');
        setTimeout(() => setSavedMsg(null), 2400);
      } else {
        setSavedMsg(isFa ? 'خطا در ذخیره یادداشت' : 'Could not save note');
        setTimeout(() => setSavedMsg(null), 2400);
      }
    } catch {
      setSavedMsg(isFa ? 'خطای شبکه' : 'Network error');
      setTimeout(() => setSavedMsg(null), 2400);
    } finally {
      setSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + 6,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      {/* Slim Top Header */}
      <View style={[styles.header, isFa && { flexDirection: 'row-reverse' }]}>
        <SnappyPressable
          onPress={() => router.back()}
          style={[styles.iconBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
          accessibilityLabel={isFa ? 'بازگشت' : 'Back'}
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
            {isFa ? 'استودیو یادداشت' : 'Love Note'}
          </Text>
        </View>

        <SnappyPressable
          onPress={() => setExpanded((e) => !e)}
          style={[styles.iconBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
          accessibilityLabel={expanded ? 'Exit fullscreen' : 'Expand canvas'}
        >
          {expanded ? (
            <Minimize2 size={17} color={theme.colors.primaryAccent} />
          ) : (
            <Maximize2 size={17} color={theme.colors.primaryText} />
          )}
        </SnappyPressable>

        {isViewingPartnerNote ? (
          <SnappyPressable
            onPress={startMyNewNote}
            style={[styles.savePill, { backgroundColor: theme.colors.secondaryAccent }]}
          >
            <PenTool size={14} color="#13111C" />
            <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 12.5 }}>
              {isFa ? 'یادداشت جدید من' : 'My Note'}
            </Text>
          </SnappyPressable>
        ) : (
          <SnappyPressable
            onPress={onSave}
            style={[
              styles.savePill,
              { backgroundColor: theme.colors.primaryAccent, opacity: saving ? 0.7 : 1 },
            ]}
          >
            <Check size={15} color="#13111C" />
            <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 13 }}>
              {saving ? '…' : isFa ? 'ذخیره' : 'Save'}
            </Text>
          </SnappyPressable>
        )}
      </View>

      {/* ONE Unified Spacious Keepsake Card — Draw on top + Write underneath */}
      <View
        style={[
          styles.studioCard,
          {
            backgroundColor: activeColor.bg,
            borderColor: activeColor.border,
          },
        ]}
      >
        {/* Author identity bar matching the Android Love Note Widget */}
        <View style={[styles.authorRow, isFa && { flexDirection: 'row-reverse' }]}>
          <View
            style={[
              styles.authorAvatar,
              {
                backgroundColor: isFromSelf
                  ? 'rgba(141,186,232,0.28)'
                  : 'rgba(240,138,157,0.28)',
              },
            ]}
          >
            <Text style={{ color: isFromSelf ? '#DCEEFF' : '#FDECF0', fontSize: 11, fontWeight: '800' }}>
              {authorInitial}
            </Text>
          </View>
          <View
            style={[
              styles.authorPill,
              {
                backgroundColor: isFromSelf
                  ? 'rgba(141,186,232,0.22)'
                  : 'rgba(240,138,157,0.22)',
              },
            ]}
          >
            <Text style={{ color: isFromSelf ? '#B8D9FA' : activeColor.accent, fontSize: 10, fontWeight: '800', letterSpacing: 0.7 }}>
              {authorLabel}
            </Text>
          </View>
          <View style={{ flex: 1 }} />
          <Text style={{ color: activeColor.accent + 'CC', fontSize: 10.5, fontWeight: '600' }}>
            {savedMsg ?? `${strokesCount}/${MAX_STROKES} · ${text.length}/280`}
          </Text>
        </View>

        {/* Large interactive drawing canvas (read-only when viewing partner's note) */}
        <View
          pointerEvents={isViewingPartnerNote ? 'none' : 'auto'}
          style={styles.canvasArea}
        >
          <DrawingCanvas
            value={drawingJson}
            onChange={setDrawingJson}
            onCommit={handleCommitStroke}
            tool={tool}
            color={brushColor}
            brushSize={brushSize}
            dotColor={themeColor === 'cream' ? 'rgba(47,36,26,0.12)' : 'rgba(255,255,255,0.08)'}
            mutedColor={activeColor.accent + '88'}
            placeholder={
              isViewingPartnerNote
                ? ''
                : isFa
                  ? 'اینجا آزادانه نقاشی بکش…'
                  : 'Sketch freely here…'
            }
            showDots={!isViewingPartnerNote}
            style={styles.canvasArea}
          />
        </View>

        {/* Subtle paper divider */}
        <View style={[styles.cardDivider, { backgroundColor: activeColor.accent + '28' }]} />

        {/* Inline styled caption input directly beneath the drawing */}
        <TextInput
          value={text}
          onChangeText={setText}
          editable={!isViewingPartnerNote}
          multiline
          maxLength={280}
          placeholder={
            isViewingPartnerNote
              ? ''
              : isFa
                ? 'یه پیام کوتاه زیر نقاشیت بنویس…'
                : 'Write a note under your drawing…'
          }
          placeholderTextColor={activeColor.accent + '88'}
          style={[
            styles.captionInput,
            {
              color: activeColor.text,
              fontFamily: activeFont.fontFamily,
              fontStyle: activeFont.fontStyle,
              letterSpacing: activeFont.letterSpacing,
              textAlign: isFa ? 'right' : 'left',
              maxHeight: expanded ? 72 : 112,
            },
          ]}
        />
      </View>

      {/* Compact Creative Studio Dock — hidden while viewing partner's read-only note, expanded, or typing */}
      {!isViewingPartnerNote && !expanded && !keyboardVisible ? (
        <View
          style={[
            styles.dock,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          {/* Dock Switcher Pills */}
          <View style={styles.dockTabs}>
            {(
              [
                { id: 'brush', icon: Brush, en: 'Brush', fa: 'قلم' },
                { id: 'stamps', icon: Sparkles, en: 'Stamps', fa: 'استیکر' },
                { id: 'style', icon: Palette, en: 'Style', fa: 'طرح' },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon;
              const active = studioTab === tab.id;
              return (
                <Pressable
                  key={tab.id}
                  onPress={() => setStudioTab(tab.id)}
                  style={[
                    styles.dockTab,
                    {
                      backgroundColor: active
                        ? theme.colors.accentSubtle
                        : 'transparent',
                    },
                  ]}
                >
                  <Icon
                    size={13.5}
                    color={active ? theme.colors.primaryAccent : theme.colors.secondaryText}
                  />
                  <Text
                    style={{
                      color: active ? theme.colors.primaryAccent : theme.colors.secondaryText,
                      fontSize: 12,
                      fontWeight: '700',
                    }}
                  >
                    {isFa ? tab.fa : tab.en}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {studioTab === 'brush' ? (
            <View style={{ gap: 10 }}>
              {/* Tools Row */}
              <View style={styles.toolRow}>
                {(
                  [
                    { id: 'pen', icon: PenTool, label: isFa ? 'قلم' : 'Pen' },
                    { id: 'marker', icon: Highlighter, label: isFa ? 'ماژیک' : 'Marker' },
                    { id: 'eraser', icon: Eraser, label: isFa ? 'پاک‌کن' : 'Erase' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = tool === item.id;
                  return (
                    <Pressable
                      key={item.id}
                      onPress={() => setTool(item.id)}
                      style={[
                        styles.toolPill,
                        {
                          backgroundColor: active
                            ? theme.colors.primaryAccent
                            : theme.colors.elevatedSurface,
                        },
                      ]}
                    >
                      <Icon size={14} color={active ? '#13111C' : theme.colors.primaryText} />
                      <Text
                        style={{
                          color: active ? '#13111C' : theme.colors.primaryText,
                          fontSize: 11.5,
                          fontWeight: '700',
                        }}
                      >
                        {item.label}
                      </Text>
                    </Pressable>
                  );
                })}
                <View style={{ flex: 1 }} />
                <Pressable
                  onPress={handleUndo}
                  disabled={undoStack.length === 0}
                  style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface, opacity: undoStack.length === 0 ? 0.35 : 1 }]}
                  accessibilityLabel="Undo"
                >
                  <Undo2 size={14} color={theme.colors.primaryText} />
                </Pressable>
                <Pressable
                  onPress={handleRedo}
                  disabled={redoStack.length === 0}
                  style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface, opacity: redoStack.length === 0 ? 0.35 : 1 }]}
                  accessibilityLabel="Redo"
                >
                  <Redo2 size={14} color={theme.colors.primaryText} />
                </Pressable>
                <Pressable
                  onPress={handleClear}
                  disabled={!drawingJson}
                  style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface, opacity: !drawingJson ? 0.35 : 1 }]}
                  accessibilityLabel="Clear drawing"
                >
                  <Trash2 size={14} color={theme.colors.danger} />
                </Pressable>
              </View>

              {/* Colors + Brush Sizes */}
              <View style={styles.colorBrushRow}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.colorsList}>
                  {DRAWING_COLORS.map((c) => {
                    const active = brushColor === c && tool !== 'eraser';
                    return (
                      <Pressable
                        key={c}
                        onPress={() => {
                          setBrushColor(c);
                          if (tool === 'eraser') setTool('pen');
                        }}
                        style={[
                          styles.colorDot,
                          {
                            backgroundColor: c,
                            borderColor: active ? theme.colors.primaryText : 'rgba(255,255,255,0.2)',
                            borderWidth: active ? 2.5 : 1,
                            transform: [{ scale: active ? 1.15 : 1 }],
                          },
                        ]}
                      />
                    );
                  })}
                </ScrollView>

                <View style={styles.sizesRow}>
                  {BRUSH_SIZES.map((sz) => {
                    const active = brushSize === sz;
                    return (
                      <Pressable
                        key={sz}
                        onPress={() => {
                          setBrushSize(sz);
                          if (tool === 'eraser') setTool('pen');
                        }}
                        style={[
                          styles.sizeBtn,
                          {
                            backgroundColor: active
                              ? theme.colors.accentSubtle
                              : theme.colors.elevatedSurface,
                          },
                        ]}
                      >
                        <View
                          style={{
                            width: Math.min(14, sz + 3),
                            height: Math.min(14, sz + 3),
                            borderRadius: 99,
                            backgroundColor: active ? theme.colors.primaryAccent : theme.colors.primaryText,
                          }}
                        />
                      </Pressable>
                    );
                  })}
                </View>
              </View>
            </View>
          ) : studioTab === 'stamps' ? (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              {STAMP_PRESETS.map((st) => (
                <SnappyPressable
                  key={st.id}
                  onPress={() => handleAddStamp(st.id)}
                  style={[styles.stampPill, { backgroundColor: theme.colors.elevatedSurface }]}
                >
                  <Text style={{ color: brushColor, fontSize: 18 }}>{st.icon}</Text>
                  <Text style={{ color: theme.colors.primaryText, fontSize: 11.5, fontWeight: '700' }}>
                    {isFa ? st.labelFa : st.labelEn}
                  </Text>
                </SnappyPressable>
              ))}
            </ScrollView>
          ) : (
            <View style={{ gap: 10 }}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                {NOTE_FONTS.map((f) => {
                  const active = fontStyle === f.id;
                  return (
                    <Pressable
                      key={f.id}
                      onPress={() => setFontStyle(f.id)}
                      style={[
                        styles.fontChip,
                        {
                          backgroundColor: active
                            ? theme.colors.accentSubtle
                            : theme.colors.elevatedSurface,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? theme.colors.primaryAccent : theme.colors.primaryText,
                          fontSize: 13.5,
                          fontFamily: f.fontFamily,
                          fontStyle: f.fontStyle,
                        }}
                      >
                        {isFa ? f.labelFa : f.labelEn}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
                {NOTE_COLORS.map((c) => {
                  const active = themeColor === c.id;
                  return (
                    <Pressable
                      key={c.id}
                      onPress={() => setThemeColor(c.id)}
                      style={[
                        styles.themeChip,
                        {
                          backgroundColor: c.bg,
                          borderColor: active ? c.accent : 'transparent',
                          borderWidth: 2,
                        },
                      ]}
                    >
                      <View style={{ width: 9, height: 9, borderRadius: 5, backgroundColor: c.accent }} />
                      <Text style={{ color: c.text, fontSize: 11.5, fontWeight: '700' }}>
                        {isFa ? c.labelFa : c.labelEn}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          )}
        </View>
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14, gap: 10 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 2,
  },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 19, lineHeight: 24, paddingHorizontal: 4 },
  savePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 14,
    height: 38,
    borderRadius: 13,
  },
  studioCard: {
    flex: 1,
    borderRadius: 26,
    borderWidth: 1.5,
    overflow: 'hidden',
    paddingTop: 12,
    paddingBottom: 10,
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingBottom: 6,
  },
  authorAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorPill: {
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 999,
  },
  canvasArea: {
    flex: 1,
    minHeight: 190,
  },
  cardDivider: {
    height: 1,
    marginHorizontal: 16,
    marginTop: 4,
    marginBottom: 4,
  },
  captionInput: {
    fontSize: 20,
    lineHeight: 27,
    paddingHorizontal: 16,
    paddingVertical: 8,
    minHeight: 54,
    textAlignVertical: 'center',
  },
  dock: {
    borderRadius: 22,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  dockTabs: {
    flexDirection: 'row',
    gap: 6,
  },
  dockTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 12,
  },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toolPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 11,
  },
  miniTool: {
    width: 32,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  colorBrushRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  colorsList: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingVertical: 2,
  },
  colorDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
  },
  sizesRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  sizeBtn: {
    width: 28,
    height: 28,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stampPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 14,
  },
  fontChip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 12,
  },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
  },
});
