import React, { useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  PanResponder,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import {
  BRUSH_SIZES,
  CANVAS_VIEWBOX_H,
  CANVAS_VIEWBOX_W,
  DRAWING_COLORS,
  DrawingStroke,
  DrawingTool,
  findStrokeIndexAtPoint,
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
export type { DrawingStroke, DrawingTool };

function round1(n: number): string {
  return (Math.round(n * 10) / 10).toString();
}

const DOT_GRID: Array<{ x: number; y: number }> = [];
for (let x = 20; x < CANVAS_VIEWBOX_W; x += 28) {
  for (let y = 18; y < CANVAS_VIEWBOX_H; y += 28) {
    DOT_GRID.push({ x, y });
  }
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
  onCommit,
  tool = 'pen',
  color = DRAWING_COLORS[0],
  brushSize = BRUSH_SIZES[1],
  dotColor = 'rgba(255,255,255,0.08)',
  mutedColor = 'rgba(255,255,255,0.45)',
  placeholder = 'Draw here with your finger…',
  showDots = true,
  onDrawingActiveChange,
  style,
}: {
  value: string;
  onChange: (nextJson: string) => void;
  /** Called once at stroke release/erase with the previous JSON snapshot for Undo/Redo history. */
  onCommit?: (prevJson: string, nextJson: string) => void;
  tool?: DrawingTool;
  color?: string;
  brushSize?: number;
  dotColor?: string;
  mutedColor?: string;
  placeholder?: string;
  showDots?: boolean;
  onDrawingActiveChange?: (drawing: boolean) => void;
  style?: object;
}) {
  const strokes = useMemo(() => parseDrawingJson(value), [value]);
  const [livePath, setLivePath] = useState('');

  const sizeRef = useRef({ w: CANVAS_VIEWBOX_W, h: CANVAS_VIEWBOX_H });
  const toolRef = useRef<DrawingTool>(tool);
  const colorRef = useRef(color);
  const brushRef = useRef(brushSize);
  const strokesRef = useRef(strokes);
  const rawValueRef = useRef(value);
  const strokeStartJsonRef = useRef(value);
  const currentPathRef = useRef('');
  const lastPtRef = useRef<{ x: number; y: number } | null>(null);
  const erasedAnyRef = useRef(false);
  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  const onActiveRef = useRef(onDrawingActiveChange);

  toolRef.current = tool;
  colorRef.current = color;
  brushRef.current = brushSize;
  strokesRef.current = strokes;
  rawValueRef.current = value;
  onChangeRef.current = onChange;
  onCommitRef.current = onCommit;
  onActiveRef.current = onDrawingActiveChange;

  const effectiveWidth = (t: DrawingTool, b: number) =>
    t === 'marker' ? Math.min(24, Math.round(b * 1.75 * 10) / 10) : b;

  const toViewBox = (lx: number, ly: number) => {
    const sx = CANVAS_VIEWBOX_W / Math.max(1, sizeRef.current.w);
    const sy = CANVAS_VIEWBOX_H / Math.max(1, sizeRef.current.h);
    return {
      x: Math.max(0, Math.min(CANVAS_VIEWBOX_W, lx * sx)),
      y: Math.max(0, Math.min(CANVAS_VIEWBOX_H, ly * sy)),
    };
  };

  const eraseAt = (lx: number, ly: number) => {
    const pt = toViewBox(lx, ly);
    const idx = findStrokeIndexAtPoint(strokesRef.current, pt.x, pt.y, 15);
    if (idx >= 0) {
      erasedAnyRef.current = true;
      const next = strokesRef.current.filter((_, i) => i !== idx);
      strokesRef.current = next;
      const nextJson = serializeDrawing(next);
      rawValueRef.current = nextJson;
      onChangeRef.current(nextJson);
    }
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
          strokeStartJsonRef.current = rawValueRef.current;
          erasedAnyRef.current = false;
          if (toolRef.current === 'eraser') {
            eraseAt(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
            return;
          }
          const pt = toViewBox(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          lastPtRef.current = pt;
          const d = `M${round1(pt.x)} ${round1(pt.y)}L${round1(pt.x + 0.1)} ${round1(pt.y + 0.1)}`;
          currentPathRef.current = d;
          setLivePath(d);
        },
        onPanResponderMove: (evt) => {
          if (toolRef.current === 'eraser') {
            eraseAt(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
            return;
          }
          const pt = toViewBox(evt.nativeEvent.locationX, evt.nativeEvent.locationY);
          const prev = lastPtRef.current;
          if (prev) {
            const dx = pt.x - prev.x;
            const dy = pt.y - prev.y;
            if (dx * dx + dy * dy < 1.8) return;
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
          if (toolRef.current === 'eraser') {
            if (erasedAnyRef.current) {
              onCommitRef.current?.(strokeStartJsonRef.current, rawValueRef.current);
            }
            erasedAnyRef.current = false;
            return;
          }
          const d = currentPathRef.current;
          currentPathRef.current = '';
          lastPtRef.current = null;
          setLivePath('');
          if (d && strokesRef.current.length < MAX_STROKES) {
            const w = effectiveWidth(toolRef.current, brushRef.current);
            const next: DrawingStroke[] = [
              ...strokesRef.current,
              { color: colorRef.current, width: w, d },
            ];
            const nextJson = serializeDrawing(next);
            onCommitRef.current?.(strokeStartJsonRef.current, nextJson);
            onChangeRef.current(nextJson);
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

  const liveWidth = effectiveWidth(tool, brushSize);

  return (
    <View onLayout={onLayout} {...panResponder.panHandlers} style={[styles.canvas, style]}>
      <Svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${CANVAS_VIEWBOX_W} ${CANVAS_VIEWBOX_H}`}
        preserveAspectRatio="none"
      >
        {showDots &&
          DOT_GRID.map((pt, i) => (
            <Circle key={i} cx={pt.x} cy={pt.y} r={1.1} fill={dotColor} />
          ))}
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
            strokeWidth={liveWidth}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ) : null}
      </Svg>

      {strokes.length === 0 && !livePath ? (
        <View pointerEvents="none" style={styles.hintOverlay}>
          <Text style={{ color: mutedColor, fontSize: 13.5, fontWeight: '500' }}>
            {placeholder}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  canvas: {
    width: '100%',
    flex: 1,
    minHeight: 200,
    overflow: 'hidden',
  },
  hintOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
