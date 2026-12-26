import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  LayoutChangeEvent,
  Modal,
  PanResponder,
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
  Plus,
  Redo2,
  RotateCcw,
  RotateCw,
  Sparkles,
  Trash2,
  Type,
  Undo2,
  X,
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
  NOTE_TEXT_COLORS,
  parseNoteElements,
  resolveFontFamilyForText,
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
  NoteTextElement,
  NoteThemeColor,
} from '../../src/services/apiClient';

type StudioTab = 'text' | 'brush' | 'stamps' | 'style';

function DraggableTextItem({
  element,
  canvasSize,
  selected,
  editable,
  onSelect,
  onEdit,
  onMove,
}: {
  element: NoteTextElement;
  canvasSize: { w: number; h: number };
  selected: boolean;
  editable: boolean;
  onSelect: () => void;
  onEdit: () => void;
  onMove: (nx: number, ny: number) => void;
}) {
  const startPos = useRef({ x: element.x, y: element.y });
  const latestMove = useRef({ w: canvasSize.w, h: canvasSize.h, onMove, onSelect, onEdit });
  latestMove.current = { w: canvasSize.w, h: canvasSize.h, onMove, onSelect, onEdit };
  const elementPosRef = useRef({ x: element.x, y: element.y });
  elementPosRef.current = { x: element.x, y: element.y };

  const lastTapRef = useRef(0);
  const movedRef = useRef(false);

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => editable,
      onMoveShouldSetPanResponder: (_, gs) =>
        editable && (Math.abs(gs.dx) > 3 || Math.abs(gs.dy) > 3),
      onPanResponderGrant: () => {
        movedRef.current = false;
        startPos.current = { ...elementPosRef.current };
        latestMove.current.onSelect();
      },
      onPanResponderMove: (_, gs) => {
        if (Math.abs(gs.dx) > 4 || Math.abs(gs.dy) > 4) movedRef.current = true;
        const { w, h } = latestMove.current;
        if (w <= 0 || h <= 0) return;
        const nx = Math.max(0.06, Math.min(0.94, startPos.current.x + gs.dx / w));
        const ny = Math.max(0.06, Math.min(0.94, startPos.current.y + gs.dy / h));
        latestMove.current.onMove(nx, ny);
      },
      onPanResponderRelease: () => {
        if (!movedRef.current) {
          const now = Date.now();
          if (now - lastTapRef.current < 320) {
            latestMove.current.onEdit();
          }
          lastTapRef.current = now;
        }
      },
    }),
  ).current;

  const fontPreset = getNoteFont(element.fontStyle);
  const fontFamily = resolveFontFamilyForText(fontPreset, element.text);
  const leftPx = element.x * canvasSize.w;
  const topPx = element.y * canvasSize.h;

  return (
    <View
      {...(editable ? panResponder.panHandlers : {})}
      pointerEvents={editable ? 'auto' : 'none'}
      style={[
        styles.draggableTextWrap,
        {
          left: leftPx,
          top: topPx,
          transform: [
            { translateX: -120 },
            { translateY: -24 },
            { rotate: `${element.rotation}deg` },
          ],
          borderColor: selected && editable ? 'rgba(255,255,255,0.75)' : 'transparent',
          borderStyle: selected && editable ? 'dashed' : 'solid',
          backgroundColor: selected && editable ? 'rgba(19,17,28,0.28)' : 'transparent',
        },
      ]}
    >
      <Text
        style={{
          color: element.color,
          fontSize: element.fontSize,
          fontFamily,
          fontStyle: fontFamily?.startsWith('Vazirmatn') ? 'normal' : fontPreset.fontStyle,
          letterSpacing: fontPreset.letterSpacing,
          textAlign: element.align,
          textShadowColor: 'rgba(0,0,0,0.35)',
          textShadowOffset: { width: 0, height: 1 },
          textShadowRadius: 3,
        }}
      >
        {element.text}
      </Text>
    </View>
  );
}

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

  const [themeColor, setThemeColor] = useState<NoteThemeColor>(stickyNote?.themeColor ?? 'rose');
  const [drawingJson, setDrawingJson] = useState<string>(stickyNote?.drawingJson ?? '');
  const [elements, setElements] = useState<NoteTextElement[]>(() =>
    parseNoteElements(
      stickyNote?.elementsJson,
      stickyNote?.text,
      stickyNote?.fontStyle,
      getNoteColor(stickyNote?.themeColor ?? 'rose').text,
    ),
  );
  const [selectedTextId, setSelectedTextId] = useState<string | null>(null);
  const [canvasSize, setCanvasSize] = useState({ w: 320, h: 420 });

  // Edit text modal
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [editFont, setEditFont] = useState<NoteFontStyle>('script');
  const [editColor, setEditColor] = useState<string>(NOTE_TEXT_COLORS[0]);

  // Creative studio tool state
  const [tool, setTool] = useState<DrawingTool>('pen');
  const [brushColor, setBrushColor] = useState<string>(DRAWING_COLORS[0]);
  const [brushSize, setBrushSize] = useState<number>(BRUSH_SIZES[1]);
  const [studioTab, setStudioTab] = useState<StudioTab>('text');
  const [expanded, setExpanded] = useState(false);
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const [redoStack, setRedoStack] = useState<string[]>([]);
  const [stampCount, setStampCount] = useState(0);
  const [composingReply, setComposingReply] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    if (stickyNote && !composingReply) {
      const nextColor = stickyNote.themeColor ?? 'rose';
      setThemeColor(nextColor);
      if (stickyNote.drawingJson !== undefined) setDrawingJson(stickyNote.drawingJson ?? '');
      setElements(
        parseNoteElements(
          stickyNote.elementsJson,
          stickyNote.text,
          stickyNote.fontStyle,
          getNoteColor(nextColor).text,
        ),
      );
    }
  }, [stickyNote?.updatedAt, composingReply]);

  const activeColor = getNoteColor(themeColor);
  const strokesCount = parseDrawingJson(drawingJson).length;
  const selectedElement = elements.find((e) => e.id === selectedTextId) ?? null;

  const isViewingPartnerNote = Boolean(
    !composingReply &&
      stickyNote?.updatedBy &&
      authUserId &&
      stickyNote.updatedBy !== authUserId &&
      (stickyNote.text?.trim() || stickyNote.drawingJson || stickyNote.elementsJson),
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
    setElements([]);
    setSelectedTextId(null);
    setDrawingJson('');
    setUndoStack([]);
    setRedoStack([]);
    setThemeColor('ocean');
  };

  const openNewTextModal = () => {
    setEditingId('__new__');
    setEditDraft('');
    setEditFont('script');
    setEditColor(activeColor.text);
  };

  const openEditTextModal = (el: NoteTextElement) => {
    setEditingId(el.id);
    setEditDraft(el.text);
    setEditFont(el.fontStyle);
    setEditColor(el.color);
  };

  const commitTextModal = () => {
    const trimmed = editDraft.trim();
    if (!trimmed) {
      if (editingId && editingId !== '__new__') {
        setElements((prev) => prev.filter((e) => e.id !== editingId));
        setSelectedTextId(null);
      }
      setEditingId(null);
      return;
    }
    if (editingId === '__new__') {
      const offset = (elements.length % 4) * 0.08;
      const newEl: NoteTextElement = {
        id: `txt-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        text: trimmed,
        x: Math.min(0.85, 0.5 + (elements.length % 2 === 0 ? -0.05 : 0.05)),
        y: Math.min(0.82, 0.34 + offset),
        fontStyle: editFont,
        fontSize: 28,
        color: editColor,
        rotation: 0,
        align: 'center',
      };
      setElements((prev) => [...prev.slice(0, 15), newEl]);
      setSelectedTextId(newEl.id);
    } else if (editingId) {
      setElements((prev) =>
        prev.map((e) =>
          e.id === editingId
            ? { ...e, text: trimmed, fontStyle: editFont, color: editColor }
            : e,
        ),
      );
    }
    setEditingId(null);
  };

  const updateSelected = (patch: Partial<NoteTextElement>) => {
    if (!selectedTextId) return;
    setElements((prev) =>
      prev.map((e) => (e.id === selectedTextId ? { ...e, ...patch } : e)),
    );
  };

  const deleteSelected = () => {
    if (!selectedTextId) return;
    setElements((prev) => prev.filter((e) => e.id !== selectedTextId));
    setSelectedTextId(null);
  };

  const handleMoveElement = (id: string, nx: number, ny: number) => {
    setElements((prev) =>
      prev.map((e) => (e.id === id ? { ...e, x: nx, y: ny } : e)),
    );
  };

  const handleCommitStroke = (prevJson: string) => {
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
      const elementsJson = JSON.stringify(elements);
      const fallbackText = elements
        .map((e) => e.text.trim())
        .filter(Boolean)
        .join(' • ')
        .slice(0, 280);
      const fallbackFont: NoteFontStyle = elements[0]?.fontStyle ?? 'script';
      const saved = await apiPutStickyNote(
        serverBaseUrl,
        accessToken,
        fallbackText,
        fallbackFont,
        themeColor,
        drawingJson,
        elementsJson,
      );
      if (saved) {
        setComposingReply(false);
        setSelectedTextId(null);
        setCoupleHubData({ stickyNote: saved });
        setSavedMsg(isFa ? 'ذخیره و ارسال شد!' : 'Saved & updated on widget!');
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

  const onCanvasLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (width > 0 && height > 0) setCanvasSize({ w: width, h: height });
  };

  // Drawing layer only intercepts touches when user is on brush tab (or explicitly erased/drew).
  const drawingActive = !isViewingPartnerNote && studioTab === 'brush';

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.background,
          paddingTop: insets.top + 6,
          paddingBottom: Math.max(insets.bottom, 10),
        },
      ]}
    >
      {/* Top Header */}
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
              {isFa ? 'یادداشت من' : 'My Note'}
            </Text>
          </SnappyPressable>
        ) : (
          <SnappyPressable
            onPress={() => { void onSave(); }}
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

      {/* Freeform Full Canvas — Draw + Multiple Draggable Text Elements */}
      <View
        style={[
          styles.studioCard,
          { backgroundColor: activeColor.bg, borderColor: activeColor.border },
        ]}
      >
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
            {savedMsg ?? `${elements.length} txt · ${strokesCount}/${MAX_STROKES}`}
          </Text>
        </View>

        {/* Full-area interactive layered canvas */}
        <Pressable
          onLayout={onCanvasLayout}
          onPress={() => {
            if (selectedTextId) setSelectedTextId(null);
          }}
          style={styles.canvasArea}
        >
          <View
            pointerEvents={drawingActive ? 'auto' : 'none'}
            style={StyleSheet.absoluteFill}
          >
            <DrawingCanvas
              value={drawingJson}
              onChange={setDrawingJson}
              onCommit={handleCommitStroke}
              tool={tool}
              color={brushColor}
              brushSize={brushSize}
              dotColor={themeColor === 'cream' ? 'rgba(47,36,26,0.12)' : 'rgba(255,255,255,0.08)'}
              mutedColor={activeColor.accent + '66'}
              placeholder={
                isViewingPartnerNote || elements.length > 0
                  ? ''
                  : isFa
                    ? 'متن اضافه کن یا این‌جا نقاشی بکش…'
                    : 'Tap + Text or switch to Brush to sketch…'
              }
              showDots={!isViewingPartnerNote}
              style={StyleSheet.absoluteFill}
            />
          </View>

          {/* Draggable freeform text layer */}
          {elements.map((el) => (
            <DraggableTextItem
              key={el.id}
              element={el}
              canvasSize={canvasSize}
              selected={el.id === selectedTextId}
              editable={!isViewingPartnerNote && !drawingActive}
              onSelect={() => {
                setSelectedTextId(el.id);
                setStudioTab('text');
              }}
              onEdit={() => openEditTextModal(el)}
              onMove={(nx, ny) => handleMoveElement(el.id, nx, ny)}
            />
          ))}
        </Pressable>
      </View>

      {/* Studio Dock */}
      {!isViewingPartnerNote && !expanded ? (
        <View
          style={[
            styles.dock,
            { backgroundColor: theme.colors.surface, borderColor: theme.colors.border },
          ]}
        >
          <View style={styles.dockTabs}>
            {(
              [
                { id: 'text', icon: Type, en: 'Text', fa: 'متن' },
                { id: 'brush', icon: Brush, en: 'Brush', fa: 'قلم' },
                { id: 'stamps', icon: Sparkles, en: 'Stamps', fa: 'استیکر' },
                { id: 'style', icon: Palette, en: 'Card', fa: 'تم' },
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
                    { backgroundColor: active ? theme.colors.accentSubtle : 'transparent' },
                  ]}
                >
                  <Icon
                    size={13.5}
                    color={active ? theme.colors.primaryAccent : theme.colors.secondaryText}
                  />
                  <Text
                    style={{
                      color: active ? theme.colors.primaryAccent : theme.colors.secondaryText,
                      fontSize: 11.5,
                      fontWeight: '700',
                    }}
                  >
                    {isFa ? tab.fa : tab.en}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          {studioTab === 'text' ? (
            <View style={{ gap: 9 }}>
              {/* Primary actions row */}
              <View style={styles.toolRow}>
                <SnappyPressable
                  onPress={openNewTextModal}
                  style={[styles.addTextPill, { backgroundColor: theme.colors.primaryAccent }]}
                >
                  <Plus size={14} color="#13111C" />
                  <Text style={{ color: '#13111C', fontSize: 12, fontWeight: '800' }}>
                    {isFa ? 'افزودن متن' : 'Add Text'}
                  </Text>
                </SnappyPressable>

                {selectedElement ? (
                  <>
                    <Pressable
                      onPress={() => openEditTextModal(selectedElement)}
                      style={[styles.miniPill, { backgroundColor: theme.colors.elevatedSurface }]}
                    >
                      <Text style={{ color: theme.colors.primaryText, fontSize: 11, fontWeight: '700' }}>
                        {isFa ? 'ویرایش' : 'Edit'}
                      </Text>
                    </Pressable>
                    <Pressable
                      onPress={() => updateSelected({ fontSize: Math.max(14, selectedElement.fontSize - 3) })}
                      style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface }]}
                    >
                      <Text style={{ color: theme.colors.primaryText, fontSize: 11.5, fontWeight: '800' }}>A-</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => updateSelected({ fontSize: Math.min(58, selectedElement.fontSize + 3) })}
                      style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface }]}
                    >
                      <Text style={{ color: theme.colors.primaryText, fontSize: 12.5, fontWeight: '800' }}>A+</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => updateSelected({ rotation: Math.max(-45, selectedElement.rotation - 8) })}
                      style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface }]}
                    >
                      <RotateCcw size={13} color={theme.colors.primaryText} />
                    </Pressable>
                    <Pressable
                      onPress={() => updateSelected({ rotation: Math.min(45, selectedElement.rotation + 8) })}
                      style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface }]}
                    >
                      <RotateCw size={13} color={theme.colors.primaryText} />
                    </Pressable>
                    <Pressable
                      onPress={deleteSelected}
                      style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface }]}
                    >
                      <Trash2 size={13} color={theme.colors.danger} />
                    </Pressable>
                  </>
                ) : (
                  <Text style={{ color: theme.colors.muted, fontSize: 11.5, marginLeft: 4 }}>
                    {isFa ? 'برای جابجایی، متن را بکشید' : 'Drag text anywhere · double-tap to edit'}
                  </Text>
                )}
              </View>

              {/* Font Picker (all 8 real fonts!) */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
                {NOTE_FONTS.map((f) => {
                  const active = selectedElement ? selectedElement.fontStyle === f.id : editFont === f.id;
                  return (
                    <Pressable
                      key={f.id}
                      onPress={() => {
                        if (selectedElement) updateSelected({ fontStyle: f.id });
                        else setEditFont(f.id);
                      }}
                      style={[
                        styles.fontChip,
                        {
                          backgroundColor: active ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                          borderColor: active ? theme.colors.primaryAccent : 'transparent',
                          borderWidth: 1,
                        },
                      ]}
                    >
                      <Text
                        style={{
                          color: active ? theme.colors.primaryAccent : theme.colors.primaryText,
                          fontSize: 14,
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

              {/* Text Color Swatches */}
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, alignItems: 'center' }}>
                {NOTE_TEXT_COLORS.map((c) => {
                  const active = selectedElement ? selectedElement.color === c : editColor === c;
                  return (
                    <Pressable
                      key={c}
                      onPress={() => {
                        if (selectedElement) updateSelected({ color: c });
                        else setEditColor(c);
                      }}
                      style={[
                        styles.colorDot,
                        {
                          backgroundColor: c,
                          borderColor: active ? theme.colors.primaryAccent : 'rgba(255,255,255,0.22)',
                          borderWidth: active ? 2.5 : 1,
                          transform: [{ scale: active ? 1.15 : 1 }],
                        },
                      ]}
                    />
                  );
                })}
              </ScrollView>
            </View>
          ) : studioTab === 'brush' ? (
            <View style={{ gap: 10 }}>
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
                        { backgroundColor: active ? theme.colors.primaryAccent : theme.colors.elevatedSurface },
                      ]}
                    >
                      <Icon size={14} color={active ? '#13111C' : theme.colors.primaryText} />
                      <Text style={{ color: active ? '#13111C' : theme.colors.primaryText, fontSize: 11.5, fontWeight: '700' }}>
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
                >
                  <Undo2 size={14} color={theme.colors.primaryText} />
                </Pressable>
                <Pressable
                  onPress={handleRedo}
                  disabled={redoStack.length === 0}
                  style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface, opacity: redoStack.length === 0 ? 0.35 : 1 }]}
                >
                  <Redo2 size={14} color={theme.colors.primaryText} />
                </Pressable>
                <Pressable
                  onPress={handleClear}
                  disabled={!drawingJson}
                  style={[styles.miniTool, { backgroundColor: theme.colors.elevatedSurface, opacity: !drawingJson ? 0.35 : 1 }]}
                >
                  <Trash2 size={14} color={theme.colors.danger} />
                </Pressable>
              </View>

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
                          { backgroundColor: active ? theme.colors.accentSubtle : theme.colors.elevatedSurface },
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
          )}
        </View>
      ) : null}

      {/* Add / Edit Text Element Modal */}
      <Modal
        visible={editingId !== null}
        transparent
        animationType="fade"
        onRequestClose={() => setEditingId(null)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.modalBackdrop}
        >
          <View style={[styles.modalCard, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ color: theme.colors.primaryText, fontSize: 15.5, fontFamily: fontForLang(language, 'bold'), flex: 1 }}>
                {editingId === '__new__'
                  ? isFa
                    ? 'متن جدید'
                    : 'Add Text'
                  : isFa
                    ? 'ویرایش متن'
                    : 'Edit Text'}
              </Text>
              <Pressable onPress={() => setEditingId(null)} hitSlop={8}>
                <X size={18} color={theme.colors.secondaryText} />
              </Pressable>
            </View>

            <TextInput
              value={editDraft}
              onChangeText={setEditDraft}
              autoFocus
              multiline
              maxLength={200}
              placeholder={isFa ? 'متن عاشقانه‌ات را بنویس…' : 'Write your message…'}
              placeholderTextColor={theme.colors.muted}
              style={[
                styles.modalInput,
                {
                  color: editColor,
                  backgroundColor: activeColor.bg,
                  borderColor: theme.colors.border,
                  fontFamily: resolveFontFamilyForText(getNoteFont(editFont), editDraft),
                  fontStyle: getNoteFont(editFont).fontStyle,
                },
              ]}
            />

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 7 }}>
              {NOTE_FONTS.map((f) => {
                const active = editFont === f.id;
                return (
                  <Pressable
                    key={f.id}
                    onPress={() => setEditFont(f.id)}
                    style={[
                      styles.fontChip,
                      {
                        backgroundColor: active ? theme.colors.accentSubtle : theme.colors.elevatedSurface,
                        borderColor: active ? theme.colors.primaryAccent : 'transparent',
                        borderWidth: 1,
                      },
                    ]}
                  >
                    <Text style={{ color: active ? theme.colors.primaryAccent : theme.colors.primaryText, fontSize: 13.5, fontFamily: f.fontFamily, fontStyle: f.fontStyle }}>
                      {isFa ? f.labelFa : f.labelEn}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {NOTE_TEXT_COLORS.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setEditColor(c)}
                  style={[
                    styles.colorDot,
                    {
                      backgroundColor: c,
                      borderColor: editColor === c ? theme.colors.primaryAccent : 'rgba(255,255,255,0.2)',
                      borderWidth: editColor === c ? 2.5 : 1,
                    },
                  ]}
                />
              ))}
            </ScrollView>

            <SnappyPressable
              onPress={commitTextModal}
              style={[styles.modalDoneBtn, { backgroundColor: theme.colors.primaryAccent }]}
            >
              <Check size={15} color="#13111C" />
              <Text style={{ color: '#13111C', fontWeight: '800', fontSize: 13.5 }}>
                {isFa ? 'قرار دادن روی کارت' : 'Place on Card'}
              </Text>
            </SnappyPressable>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 14, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 2 },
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
  },
  authorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 14,
    paddingBottom: 6,
    zIndex: 10,
  },
  authorAvatar: {
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  authorPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999 },
  canvasArea: { flex: 1, position: 'relative', overflow: 'hidden' },
  draggableTextWrap: {
    position: 'absolute',
    width: 240,
    minHeight: 44,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dock: { borderRadius: 22, borderWidth: 1, padding: 12, gap: 10 },
  dockTabs: { flexDirection: 'row', gap: 5 },
  dockTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 8,
    borderRadius: 12,
  },
  toolRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  addTextPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 11,
  },
  miniPill: {
    paddingHorizontal: 10,
    height: 32,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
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
  colorBrushRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  colorsList: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 2 },
  colorDot: { width: 24, height: 24, borderRadius: 12 },
  sizesRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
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
  fontChip: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: 12 },
  themeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 12,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10, 8, 16, 0.74)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
    gap: 12,
  },
  modalInput: {
    minHeight: 88,
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
    fontSize: 22,
    textAlign: 'center',
    textAlignVertical: 'center',
  },
  modalDoneBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 14,
  },
});
