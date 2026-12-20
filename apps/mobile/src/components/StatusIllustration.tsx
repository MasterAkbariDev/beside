import React from 'react';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

export type MovementStatusKind =
  | 'stationary'
  | 'walking'
  | 'running'
  | 'cycling'
  | 'driving'
  | 'unknown';

/**
 * Multi-colored illustrated SVG artwork for partner movement & activity status.
 */
export function StatusIllustration({
  status,
  size = 20,
}: {
  status: MovementStatusKind;
  size?: number;
}) {
  switch (status) {
    case 'driving':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          {/* Sleek pink/rose car */}
          <Path
            d="M4.5 13 L6.8 8.2 C7.2 7.4 8 7 8.9 7 H15.1 C16 7 16.8 7.4 17.2 8.2 L19.5 13 Z"
            fill="#F08A9D"
          />
          <Path
            d="M7.5 12.2 L8.7 9 H15.3 L16.5 12.2 Z"
            fill="#B7D7F5"
          />
          <Rect x={3} y={12} width={18} height={5.2} rx={2.4} fill="#E06C84" />
          <Circle cx={6.2} cy={14.5} r={1.1} fill="#FFE6A8" />
          <Circle cx={17.8} cy={14.5} r={1.1} fill="#FFE6A8" />
          <Circle cx={7.2} cy={17.8} r={2.1} fill="#252932" stroke="#D5DCE0" strokeWidth={0.9} />
          <Circle cx={16.8} cy={17.8} r={2.1} fill="#252932" stroke="#D5DCE0" strokeWidth={0.9} />
        </Svg>
      );
    case 'walking':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          {/* Colorful sneaker */}
          <Path
            d="M4 15.5 C4 13.5 5.5 12 7.5 12 L10.5 8.5 L13.5 10.5 C15 11.5 17 12.2 19 12.6 C20.2 12.8 21 13.8 21 15 V16.5 H4 Z"
            fill="#6CD4B0"
          />
          <Rect x={3.5} y={16} width={18} height={2.8} rx={1.4} fill="#FFFFFF" />
          <Path d="M10.5 11.5 L12.5 13 M12.8 12.2 L14.5 13.5" stroke="#FFF6F8" strokeWidth={1.3} strokeLinecap="round" />
        </Svg>
      );
    case 'running':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          {/* Dynamic flame + speed streak */}
          <Path
            d="M13 3 C13 3 18.5 7.2 18.5 12.5 C18.5 16.5 15.6 19.5 12 19.5 C8.4 19.5 5.5 16.5 5.5 12.5 C5.5 10.2 6.8 8.1 8.5 6.8 C8.5 6.8 8.2 9.5 10.2 10.2 C10.2 10.2 9.5 6.2 13 3 Z"
            fill="#F59F72"
          />
          <Path
            d="M12.2 9.5 C12.2 9.5 15 11.6 15 14.2 C15 16 13.7 17.4 12 17.4 C10.3 17.4 9 16 9 14.2 C9 12.8 9.9 11.5 10.8 10.8"
            fill="#FFE29A"
          />
        </Svg>
      );
    case 'cycling':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx={6.5} cy={16} r={3.6} fill="none" stroke="#8CC0F0" strokeWidth={1.8} />
          <Circle cx={17.5} cy={16} r={3.6} fill="none" stroke="#8CC0F0" strokeWidth={1.8} />
          <Path
            d="M6.5 16 L10.5 10 H15 L17.5 16 M10.5 10 L12.5 16 H6.5 M14 8 H16.5"
            fill="none"
            stroke="#F0C987"
            strokeWidth={1.7}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'stationary':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          {/* Cozy warm heart + soft aura */}
          <Ellipse cx={12} cy={13} rx={8.5} ry={7.5} fill="#F497AA" opacity={0.22} />
          <Path
            d="M12 18.8 C12 18.8 5.2 14.4 5.2 9.8 C5.2 7.6 6.9 6 9 6 C10.4 6 11.4 6.7 12 7.7 C12.6 6.7 13.6 6 15 6 C17.1 6 18.8 7.6 18.8 9.8 C18.8 14.4 12 18.8 12 18.8 Z"
            fill="#F497AA"
          />
          <Circle cx={9} cy={9.2} r={1.1} fill="#FFEBF0" opacity={0.75} />
        </Svg>
      );
    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx={12} cy={12} r={8} fill="#8E849E" opacity={0.25} />
          <Circle cx={12} cy={12} r={3.5} fill="#8E849E" />
        </Svg>
      );
  }
}
