import React from 'react';
import Svg, { Circle, Path, Polygon, Rect } from 'react-native-svg';
import { PlaceCategory } from '../types/domain';

/**
 * Multi-colored illustrated SVG badges for Saved Places,
 * shared identically between the Places tab and Map bubble pins.
 */
export function PlaceIllustration({
  category,
  size = 24,
}: {
  category: PlaceCategory;
  size?: number;
}) {
  switch (category) {
    case 'home':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Polygon points="12,3 3,11 21,11" fill="#F08A9D" />
          <Rect x={5} y={11} width={14} height={9.5} rx={1.5} fill="#F6F2F4" />
          <Rect x={10} y={14.5} width={4} height={6} rx={1} fill="#F0C987" />
        </Svg>
      );
    case 'work':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Rect x={3} y={7} width={18} height={13} rx={2.5} fill="#8DBAE8" />
          <Path
            d="M9 7 V5.2 C9 4.5 9.5 4 10.2 4 H13.8 C14.5 4 15 4.5 15 5.2 V7"
            stroke="#F0C987"
            strokeWidth={2}
            fill="none"
          />
          <Rect x={3} y={11.5} width={18} height={2} fill="#1B1826" opacity={0.25} />
          <Circle cx={12} cy={12.5} r={1.6} fill="#F0C987" />
        </Svg>
      );
    case 'university':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Polygon points="12,4 2,9.5 12,15 22,9.5" fill="#F0C987" />
          <Path d="M6.5 12.5 V17.2 C6.5 18.8 17.5 18.8 17.5 17.2 V12.5" fill="#8DBAE8" />
          <Path d="M20 10.5 V16.5" stroke="#F08A9D" strokeWidth={1.8} strokeLinecap="round" />
        </Svg>
      );
    case 'gym':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Rect x={2.5} y={8} width={3} height={8} rx={1} fill="#6CD4B0" />
          <Rect x={18.5} y={8} width={3} height={8} rx={1} fill="#6CD4B0" />
          <Rect x={5.5} y={6.5} width={2.5} height={11} rx={1} fill="#8DBAE8" />
          <Rect x={16} y={6.5} width={2.5} height={11} rx={1} fill="#8DBAE8" />
          <Rect x={8} y={10.8} width={8} height={2.4} fill="#F0C987" />
        </Svg>
      );
    case 'cafe':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path d="M5 9 H16 V15.5 C16 18 13.8 19.5 10.5 19.5 C7.2 19.5 5 18 5 15.5 Z" fill="#E8BC8A" />
          <Path d="M16 10.5 H18 C19.4 10.5 20.2 11.4 20.2 12.8 C20.2 14.2 19.4 15 18 15 H16" stroke="#F08A9D" strokeWidth={1.8} fill="none" />
          <Path d="M8.5 5.5 Q9.5 4 8.5 2.5 M12.5 5.5 Q13.5 4 12.5 2.5" stroke="#F6F2F4" strokeWidth={1.5} strokeLinecap="round" fill="none" />
        </Svg>
      );
    case 'park':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Circle cx={18} cy={5.5} r={2.4} fill="#F0C987" />
          <Polygon points="10,4 4,14 16,14" fill="#6CD4B0" />
          <Polygon points="10,9 3,17.5 17,17.5" fill="#46A685" />
          <Rect x={8.8} y={17.5} width={2.4} height={3.5} fill="#E8BC8A" />
        </Svg>
      );
    case 'heart':
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Path
            d="M12 20.5 C12 20.5 4 15 4 9.5 C4 6.7 6.2 4.5 8.8 4.5 C10.4 4.5 11.4 5.3 12 6.3 C12.6 5.3 13.6 4.5 15.2 4.5 C17.8 4.5 20 6.7 20 9.5 C20 15 12 20.5 12 20.5 Z"
            fill="#F08A9D"
          />
          <Circle cx={8.5} cy={8.5} r={1.3} fill="#FFE4EC" opacity={0.85} />
        </Svg>
      );
    default:
      return (
        <Svg width={size} height={size} viewBox="0 0 24 24">
          <Polygon
            points="12,3 14.7,8.8 21,9.6 16.4,14 17.6,20.2 12,17.2 6.4,20.2 7.6,14 3,9.6 9.3,8.8"
            fill="#F0C987"
          />
          <Circle cx={12} cy={12} r={2.2} fill="#F08A9D" />
        </Svg>
      );
  }
}
