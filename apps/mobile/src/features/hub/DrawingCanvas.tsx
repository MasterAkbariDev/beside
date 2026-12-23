import React, { useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { RotateCcw, Trash2 } from 'lucide-react-native';

import {
  BRUSH_SIZES,
  CANVAS_VIEWBOX_H,
  CANVAS_VIEWBOX_W,
  DRAWING_COLORS,
  DrawingStroke,
  MAX_STROKES,
  parseDrawingJson,
  serializeDrawing,
} from './drawingUtils';

export {
  BRUSH_SIZES,
  CANVAS_VIEWBOX_H,
  CANVAS_VIEWBOX_W,
  DRAWING_COLORS,
  MAX_STROKES,
  parseDrawingJson,
  serializeDrawing,
};
export type { DrawingStroke };

function round1(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

export function DrawingPreview({
  drawingJson,
  height = 56,
  style,
}: {
  drawingJson?: string | null;
  height?: number;
  style?: object;
}) {
  const strokes = useMemo(() => parseDrawingJson(drawingJson), [drawingJson]);
  if (strokes.length === 0) return null;
  return (
    <View style={[{ height, width: '100%', overflow: 'hidden' }, style]} pointerEvents="none">
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${CANVAS_VIEWBOX_W} ${CANVAS_VIEWBOX_H}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {strokes.map((s, idx) => (
          <Path
            key={`${idx}-${s.d.length}`}
            d={s.d}
            stroke={s.color}
            strokeWidth={s.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
      </Svg>
    </View>
  );
}

export function DrawingCanvas({
  value,
  onChange,
  backgroundColor,
  borderColor,
  accentColor,
  textColor,
  mutedColor,
  isFa = false,
  onDrawingActiveChange,
}: {
  value: string;
  onChange: (nextJson: string) => void;
  backgroundColor: string;
  borderColor: string;
  accentColor: string;
  textColor: string;
  mutedColor: string;
  isFa?: boolean;
  onDrawingActiveChange?: (drawing: boolean) => void;
}) {
  const strokes = useMemo(() => parseDrawingJson(value), [value]);
  const [color, setColor] = useState<string>(DRAWING_COLORS[0]);
  const [brush, setBrush] = useState<number>(BRUSH_SIZES[1]);
  const [livePath, setLivePath] = useState<string>('');

  const sizeRef = useRef({ w: CANVAS_VIEWBOX_W, h: CANVAS_VIEWBOX_H });
  const colorRef = useRef(color);
  const brushRef = useRef(brush);
  const strokesRef = useRef(strokes);
  const currentPathRef = useRef('');
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const onChangeRef = useRef(onChange);
  const onActiveRef = useRef(onDrawingActiveChange);

  colorRef.current = color;
  brushRef.current = brush;
  strokesRef.current = strokes;
  onChangeRef.current = onChange;
  onActiveRef.current = onDrawingActiveChange;

  const toViewBox = (lx: number, ly: number) => {
    const sx = CANVAS_VIEWBOX_W / Math.max(1, sizeRef.current.w);
    const sy = CANVAS_VIEWBOX_H / Math.max(1, sizeRef.current.h);
    return {
      x: Math.max(0, Math.min(CANVAS_VIEWBOX_W, lx * sx)),
      y: Math.max(0, Math.min(CANVAS_VIEWBOX_H, ly * sy)),
    };
  };

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (evt) => {
          onActiveRef.current?.(true);
          const pt = toViewBox(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          lastPtRef.current = pt;
          const d = `M${round1(pt.x)} ${round1(pt.y)}L${round1(pt.x + 0.1)} ${round1(pt.y + 0.1)}`;
          currentPathRef.current = d;
          setLivePath(d);
        },
        onPanResponderMove: (evt) => {
          const pt = toViewBox(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          const prev = lastPtRef.current;
          if (prev) {
            const dx = pt.x - prev.x;
            const dy = pt.y - prev.y;
            if (dx * dx + dy * dy < 2.2) return;
            const midX = (prev.x + pt.x) / 2;
            const midY = (prev.y + pt.y) / 2;
            currentPathRef.current += `Q${round1(prev.x)} ${round1(prev.y)} ${round1(midX)} ${round1(midY)}`;
          } else {
            currentPathRef.current = `M${round1(pt.x)} ${round1(pt.y)}`;
          }
          lastPtRef.current = pt;
          setLivePath(currentPathRef.current);
        },
        onPanResponderRelease: () => {
          onActiveRef.current?.(false);
          const d = currentPathRef.current;
          currentPathRef.current = '';
          lastPtRef.current = null;
          setLivePath('');
          if (d && strokesRef.current.length < MAX_STROKES) {
            const next: DrawingStroke[] = [
              ...strokesRef.current,
              { color: colorRef.current, width: brushRef.current, d },
            ];
            onChangeRef.current(serializeDrawing(next));
          }
        },
        onPanResponderTerminate: () => {
          onActiveRef.current?.(false);
          currentPathRef.current = '';
          lastPtRef.current = null;
          setLivePath('');
        },
      }),
    [],
  );

  const onLayout = (e: LayoutChangeEvent) => {
    sizeRef.current = {
      w: e.nativeEvent.layout.width,
      h: e.nativeEvent.layout.height,
    };
  };

  const onUndo = () => {
    if (strokes.length === 0) return;
    onChange(serializeDrawing(strokes.slice(0, -1)));
  };

  const onClear = () => {
    onChange('');
  };

  return (
    <View style={styles.wrap}>
      <View
        onLayout={onLayout}
        {...panResponder.panHandlers}
        style={[
          styles.canvas,
          { backgroundColor, borderColor },
        ]}
      >
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${CANVAS_VIEWBOX_W} ${CANVAS_VIEWBOX_H}`}
          preserveAspectRatio="none"
        >
          {strokes.map((s, idx) => (
            <Path
              key={`${idx}-${s.d.length}`}
              d={s.d}
              stroke={s.color}
              strokeWidth={s.width}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ))}
          {livePath ? (
            <Path
              d={livePath}
              stroke={color}
              strokeWidth={brush}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
            />
          ) : null}
        </Svg>
        {strokes.length === 0 && !livePath ? (
          <View pointerEvents="none" style={styles.hintOverlay}>
            <Text style={{ color: mutedColor, fontSize: 13 }}>
              {isFa ? 'اینجا با انگشت نقاشی بکش…' : 'Draw something sweet here…'}
            </Text>
          </View>
        ) : null}
      </View>

      {/* Toolbar: colors, brush sizes, undo, clear */}
      <View style={styles.toolbar}>
        <View style={styles.colors}>
          {DRAWING_COLORS.map((c) => {
            const active = color === c;
            return (
              <Pressable
                key={c}
                onPress={() => setColor(c)}
                hitSlop={6}
                style={[
                  styles.colorDot,
                  {
                    backgroundColor: c,
                    borderColor: active ? textColor : 'transparent',
                    transform: [{ scale: active ? 1.15 : 1 }],
                  },
                ]}
              />
            );
          })}
        </View>

        <View style={styles.toolsRight}>
          {BRUSH_SIZES.map((sz) => {
            const active = brush === sz;
            return (
              <Pressable
                key={sz}
                onPress={() => setBrush(sz)}
                hitSlop={6}
                style={[
                  styles.brushBtn,
                  { borderColor: active ? accentColor : borderColor },
                ]}
              >
                <View
                  style={{
                    width: sz * 2 + 2,
                    height: sz * 2 + 2,
                    borderRadius: 99,
                    backgroundColor: active ? accentColor : textColor,
                  }}
                />
              </Pressable>
            );
          })}
          <Pressable
            onPress={onUndo}
            disabled={strokes.length === 0}
            hitSlop={6}
            style={[styles.actionBtn, { borderColor, opacity: strokes.length === 0 ? 0.35 : 1 }]}
            accessibilityLabel={isFa ? 'واگرد' : 'Undo'}
          >
            <RotateCcw size={14} color={textColor} />
          </Pressable>
          <Pressable
            onPress={onClear}
            disabled={strokes.length === 0}
            hitSlop={6}
            style={[styles.actionBtn, { borderColor, opacity: strokes.length === 0 ? 0.35 : 1 }]}
            accessibilityLabel={isFa ? 'پاک کردن' : 'Clear drawing'}
          >
            <Trash2 size={14} color={textColor} />
          </Pressable>
        </View>
      </View>

      <Text style={{ color: mutedColor, fontSize: 11, textAlign: 'right' }}>
        {strokes.length} / {MAX_STROKES} {isFa ? 'خط' : 'strokes'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 10 },
  canvas: {
    width: '100%',
    aspectRatio: CANVAS_VIEWBOX_W / CANVAS_VIEWBOX_H,
    borderRadius: 18,
    borderWidth: 1.5,
    overflow: 'hidden',
  },
  hintOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  colors: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  colorDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
  },
  toolsRight: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  brushBtn: {
    width: 28,
    height: 28,
    borderRadius: 9,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionBtn: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1.2,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
