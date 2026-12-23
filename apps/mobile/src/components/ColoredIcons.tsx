import React from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { LocationConfidence } from '../types/domain';

const INACTIVE_STROKE = '#8E849E';

export function ColoredMapTabIcon({ active }: { active: boolean }) {
  const stroke = active ? '#F08A9D' : INACTIVE_STROKE;
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Circle
        cx={12}
        cy={12}
        r={9}
        fill={active ? '#F08A9D' : 'none'}
        fillOpacity={active ? 0.22 : 0}
        stroke={stroke}
        strokeWidth={1.8}
      />
      <Path
        d="M15.6 8.4 L13.1 13.6 L8.4 15.6 L10.9 10.4 Z"
        fill={active ? '#F6F2F4' : INACTIVE_STROKE}
      />
    </Svg>
  );
}

export function ColoredChatTabIcon({ active }: { active: boolean }) {
  const stroke = active ? '#F08A9D' : INACTIVE_STROKE;
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M4 6.5 C4 5.1 5.1 4 6.5 4 H17.5 C18.9 4 20 5.1 20 6.5 V14.5 C20 15.9 18.9 17 17.5 17 H9 L5 20.2 V17 H6.5 C5.1 17 4 15.9 4 14.5 Z"
        fill={active ? '#F08A9D' : 'none'}
        fillOpacity={active ? 0.22 : 0}
        stroke={stroke}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Circle cx={9} cy={10.5} r={1.2} fill={active ? '#F6F2F4' : INACTIVE_STROKE} />
      <Circle cx={12.5} cy={10.5} r={1.2} fill={active ? '#F6F2F4' : INACTIVE_STROKE} />
      <Circle cx={16} cy={10.5} r={1.2} fill={active ? '#F6F2F4' : INACTIVE_STROKE} />
    </Svg>
  );
}

export function ColoredHistoryTabIcon({ active }: { active: boolean }) {
  const stroke = active ? '#F08A9D' : INACTIVE_STROKE;
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Circle
        cx={12}
        cy={12}
        r={9}
        fill={active ? '#F08A9D' : 'none'}
        fillOpacity={active ? 0.22 : 0}
        stroke={stroke}
        strokeWidth={1.8}
      />
      <Path
        d="M12 7.5 V12.5 L15.5 14.5"
        stroke={active ? '#F6F2F4' : INACTIVE_STROKE}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </Svg>
  );
}

export function ColoredPlacesTabIcon({ active }: { active: boolean }) {
  const stroke = active ? '#F08A9D' : INACTIVE_STROKE;
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M12 21 C12 21 18.5 14.8 18.5 10 C18.5 6.4 15.6 3.5 12 3.5 C8.4 3.5 5.5 6.4 5.5 10 C5.5 14.8 12 21 12 21 Z"
        fill={active ? '#F08A9D' : 'none'}
        fillOpacity={active ? 0.22 : 0}
        stroke={stroke}
        strokeWidth={1.8}
      />
      <Circle cx={12} cy={10} r={2.6} fill={active ? '#F6F2F4' : INACTIVE_STROKE} />
    </Svg>
  );
}

export function ColoredHubTabIcon({ active }: { active: boolean }) {
  const stroke = active ? '#F08A9D' : INACTIVE_STROKE;
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M12 20.5 C12 20.5 4.2 15.6 4.2 9.4 C4.2 6.4 6.5 4.3 9.2 4.3 C10.7 4.3 11.7 5.2 12 6.1 C12.3 5.2 13.3 4.3 14.8 4.3 C17.5 4.3 19.8 6.4 19.8 9.4 C19.8 15.6 12 20.5 12 20.5 Z"
        fill={active ? '#F08A9D' : 'none'}
        fillOpacity={active ? 0.24 : 0}
        stroke={stroke}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Circle cx={17.5} cy={5.5} r={1.6} fill={active ? '#F0C987' : INACTIVE_STROKE} />
    </Svg>
  );
}

export function ColoredSleepTabIcon({ active }: { active: boolean }) {
  const stroke = active ? '#F08A9D' : INACTIVE_STROKE;
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24">
      <Path
        d="M19.5 14.5 A7.5 7.5 0 0 1 9.5 4.5 A8 8 0 1 0 19.5 14.5 Z"
        fill={active ? '#F08A9D' : 'none'}
        fillOpacity={active ? 0.24 : 0}
        stroke={stroke}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
      <Circle cx={16.5} cy={7} r={1.1} fill={active ? '#F0C987' : INACTIVE_STROKE} />
    </Svg>
  );
}

/**
 * Distinct GPS satellite-beacon accuracy icon (clearly different from Wi-Fi & Cellular).
 */
export function AccuracyBarsIcon({
  confidence,
  size = 18,
}: {
  confidence: LocationConfidence;
  size?: number;
}) {
  const color =
    confidence === 'high'
      ? '#6CD4B0'
      : confidence === 'medium'
        ? '#F0C987'
        : confidence === 'low'
          ? '#E87C88'
          : '#8E849E';

  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <Path
        d="M12.2 4.4 L15.6 7.8 L13.4 10 L10 6.6 Z"
        fill={color}
        opacity={confidence === 'unavailable' ? 0.35 : 0.95}
      />
      <Rect x={7.4} y={2.2} width={3.6} height={2.4} rx={0.6} fill={color} opacity={0.7} />
      <Rect x={15.4} y={9.2} width={2.4} height={3.6} rx={0.6} fill={color} opacity={0.7} />
      {confidence === 'high' ? (
        <Path
          d="M4.2 12.2 A6.8 6.8 0 0 0 7.8 15.8"
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
        />
      ) : null}
      {confidence === 'high' || confidence === 'medium' ? (
        <Path
          d="M6.4 10.4 A4.2 4.2 0 0 0 9.6 13.6"
          fill="none"
          stroke={color}
          strokeWidth={1.6}
          strokeLinecap="round"
          opacity={confidence === 'high' ? 1 : 0.75}
        />
      ) : null}
      <Circle
        cx={4.5}
        cy={15.5}
        r={1.7}
        fill={color}
        opacity={confidence === 'unavailable' ? 0.35 : 1}
      />
    </Svg>
  );
}

/**
 * Real cellular signal bars reflecting 0..4 strength level.
 */
export function RealSignalIcon({
  level = 3,
  size = 16,
  color = '#6CD4B0',
}: {
  level?: number;
  size?: number;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(4, Math.round(level)));
  const bars = [
    { x: 2.5, y: 13, h: 4 },
    { x: 6.5, y: 10, h: 7 },
    { x: 10.5, y: 7, h: 10 },
    { x: 14.5, y: 4, h: 13 },
  ];
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      {bars.map((b, i) => {
        const active = i < clamped;
        return (
          <Rect
            key={b.x}
            x={b.x}
            y={b.y}
            width={2.6}
            height={b.h}
            rx={0.8}
            fill={active ? color : 'none'}
            stroke={color}
            strokeWidth={1.1}
            opacity={active ? 1 : 0.35}
          />
        );
      })}
    </Svg>
  );
}

/**
 * Real Wi-Fi signal arcs reflecting 0..4 strength level.
 */
export function RealWifiIcon({
  level = 3,
  size = 16,
  color = '#6CD4B0',
}: {
  level?: number;
  size?: number;
  color?: string;
}) {
  const clamped = Math.max(0, Math.min(4, Math.round(level)));
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <Path
        d="M2.5 7.5 A11 11 0 0 1 17.5 7.5"
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        opacity={clamped >= 4 ? 1 : 0.25}
      />
      <Path
        d="M5 10.2 A7.4 7.4 0 0 1 15 10.2"
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        opacity={clamped >= 3 ? 1 : 0.25}
      />
      <Path
        d="M7.6 12.9 A3.8 3.8 0 0 1 12.4 12.9"
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        opacity={clamped >= 2 ? 1 : 0.25}
      />
      <Circle cx={10} cy={15.6} r={1.4} fill={color} opacity={clamped >= 1 ? 1 : 0.25} />
    </Svg>
  );
}

/**
 * Empty cellular antenna bars with a diagonal slash for Offline state.
 */
export function OfflineAntennaIcon({
  size = 16,
  color = '#E87C88',
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 20 20">
      <Rect x={2.5} y={13} width={2.6} height={4} rx={0.8} fill="none" stroke={color} strokeWidth={1.2} opacity={0.55} />
      <Rect x={6.5} y={10} width={2.6} height={7} rx={0.8} fill="none" stroke={color} strokeWidth={1.2} opacity={0.55} />
      <Rect x={10.5} y={7} width={2.6} height={10} rx={0.8} fill="none" stroke={color} strokeWidth={1.2} opacity={0.55} />
      <Rect x={14.5} y={4} width={2.6} height={13} rx={0.8} fill="none" stroke={color} strokeWidth={1.2} opacity={0.55} />
      <Path d="M2.5 3 L17.5 17" stroke={color} strokeWidth={1.8} strokeLinecap="round" />
    </Svg>
  );
}

/**
 * Distinct permission-revoked shield+slash illustration.
 */
export function PermissionRevokedIcon({
  size = 18,
  color = '#E87C88',
}: {
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d="M12 2.5 L19 5.5 V11.5 C19 16.2 15.8 20.1 12 21.5 C8.2 20.1 5 16.2 5 11.5 V5.5 Z"
        fill={color}
        fillOpacity={0.18}
        stroke={color}
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      <Path
        d="M9 9 L15 15 M15 9 L9 15"
        stroke={color}
        strokeWidth={1.9}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/**
 * Illustrated SVG battery indicator colored by charge level + charging bolt.
 */
export function BatteryIllustration({
  percent,
  isCharging,
  size = 20,
}: {
  percent: number;
  isCharging?: boolean;
  size?: number;
}) {
  const clamped = Math.max(0, Math.min(100, percent));
  const fill =
    clamped > 50 ? '#6CD4B0' : clamped > 20 ? '#F0C987' : '#E87C88';
  const fillWidth = Math.max(1.5, (clamped / 100) * 14);

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Rect
        x={2}
        y={6.5}
        width={17.5}
        height={11}
        rx={2.8}
        fill="#1E1A28"
        stroke={fill}
        strokeWidth={1.6}
      />
      <Rect x={20} y={9.8} width={2} height={4.4} rx={1} fill={fill} opacity={0.85} />
      <Rect x={3.8} y={8.3} width={fillWidth} height={7.4} rx={1.6} fill={fill} />
      {isCharging ? (
        <Path
          d="M11.8 7.5 L8.8 12.2 H11.2 L10.2 16.5 L13.8 11.6 H11.3 Z"
          fill="#FFFFFF"
        />
      ) : null}
    </Svg>
  );
}
