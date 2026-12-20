import React from 'react';
import Svg, {
  Circle,
  ClipPath,
  Defs,
  Ellipse,
  G,
  Path,
  Rect,
} from 'react-native-svg';

export interface AvatarPreset {
  id: string;
  label: string;
  bg: string;
  accent: string;
}

export const AVATAR_PRESETS: AvatarPreset[] = [
  { id: 'kitty', label: 'Mochi', bg: '#3B2336', accent: '#F497AA' },
  { id: 'fox', label: 'Kitsune', bg: '#3F2720', accent: '#F59F72' },
  { id: 'owl', label: 'Pip', bg: '#1E3147', accent: '#8CC0F0' },
  { id: 'bear', label: 'Boba', bg: '#382A21', accent: '#E8BC8A' },
  { id: 'bunny', label: 'Lumi', bg: '#2E2347', accent: '#C6AAFA' },
  { id: 'panda', label: 'Poko', bg: '#1B362E', accent: '#72DDB8' },
];

function KawaiiEyes({
  leftX = 24.5,
  rightX = 39.5,
  y = 33,
  r = 3.1,
}: {
  leftX?: number;
  rightX?: number;
  y?: number;
  r?: number;
}) {
  return (
    <>
      <Circle cx={leftX} cy={y} r={r} fill="#211B2B" />
      <Circle cx={rightX} cy={y} r={r} fill="#211B2B" />
      <Circle cx={leftX - r * 0.32} cy={y - r * 0.34} r={r * 0.38} fill="#FFFFFF" />
      <Circle cx={rightX - r * 0.32} cy={y - r * 0.34} r={r * 0.38} fill="#FFFFFF" />
      <Circle cx={leftX + r * 0.28} cy={y + r * 0.32} r={r * 0.18} fill="#FFFFFF" opacity={0.85} />
      <Circle cx={rightX + r * 0.28} cy={y + r * 0.32} r={r * 0.18} fill="#FFFFFF" opacity={0.85} />
    </>
  );
}

/**
 * Custom Beside plushie-style character avatars (inspired by Widgetable):
 * chubby head + shoulders, cozy accessories, glossy kawaii eyes, and rosy blush.
 */
export function UserAvatar({
  avatarId,
  size = 40,
}: {
  avatarId?: string;
  initials?: string;
  size?: number;
}) {
  const id = avatarId ?? 'kitty';
  const preset = AVATAR_PRESETS.find((a) => a.id === id) ?? AVATAR_PRESETS[0];
  const clipId = `avatar-clip-${id}-${size}`;

  return (
    <Svg width={size} height={size} viewBox="0 0 64 64">
      <Defs>
        <ClipPath id={clipId}>
          <Circle cx={32} cy={32} r={29} />
        </ClipPath>
      </Defs>

      {/* Cozy backdrop circle */}
      <Circle cx={32} cy={32} r={29.5} fill={preset.bg} />
      {/* Soft inner aura */}
      <Circle cx={32} cy={35} r={22} fill={preset.accent} opacity={0.14} />

      <G clipPath={`url(#${clipId})`}>
        {id === 'kitty' ? (
          <>
            {/* Chubby body + collar */}
            <Ellipse cx={32} cy={59} rx={16} ry={13} fill="#FFEBF0" />
            <Path d="M21,49 Q32,53 43,49" stroke="#E86A89" strokeWidth={3.2} fill="none" strokeLinecap="round" />
            <Circle cx={32} cy={52.5} r={2.8} fill="#F2C879" />
            {/* Pointy cat ears */}
            <Path d="M14,29 L16,11 L28,22 Z" fill="#FFF3F6" stroke="#F497AA" strokeWidth={1.6} strokeLinejoin="round" />
            <Path d="M50,29 L48,11 L36,22 Z" fill="#FFF3F6" stroke="#F497AA" strokeWidth={1.6} strokeLinejoin="round" />
            <Path d="M17,26 L18,15 L25,22 Z" fill="#F9B8C6" />
            <Path d="M47,26 L46,15 L39,22 Z" fill="#F9B8C6" />
            {/* Chubby head */}
            <Ellipse cx={32} cy={34} rx={18.5} ry={15.5} fill="#FFF5F8" />
            {/* Forehead stripes */}
            <Path d="M32,19 L32,23 M28,20 L29,23 M36,20 L35,23" stroke="#F497AA" strokeWidth={2} strokeLinecap="round" />
            {/* Little heart hairclip */}
            <Circle cx={44} cy={22} r={2.5} fill="#F06D8B" />
            {/* Blush */}
            <Ellipse cx={19.5} cy={37.5} rx={3.6} ry={2} fill="#F695AB" opacity={0.65} />
            <Ellipse cx={44.5} cy={37.5} rx={3.6} ry={2} fill="#F695AB" opacity={0.65} />
            <KawaiiEyes leftX={24.5} rightX={39.5} y={33.5} r={3.2} />
            {/* Nose + w mouth */}
            <Ellipse cx={32} cy={37} rx={2} ry={1.4} fill="#F06D8B" />
            <Path d="M28.5,39.2 Q30.2,41.4 32,39.2 Q33.8,41.4 35.5,39.2" stroke="#4D3540" strokeWidth={1.6} fill="none" strokeLinecap="round" />
            {/* Whiskers */}
            <Path d="M11,34 L16,35 M11,38 L16,38 M53,34 L48,35 M53,38 L48,38" stroke="#E0A5B3" strokeWidth={1.4} strokeLinecap="round" />
          </>
        ) : id === 'fox' ? (
          <>
            {/* Scarf + shoulders */}
            <Ellipse cx={32} cy={59} rx={16} ry={13} fill="#F38D5D" />
            <Path d="M20,49 Q32,54 44,49" stroke="#8CC0F0" strokeWidth={4.5} fill="none" strokeLinecap="round" />
            <Rect x={34} y={50} width={5} height={9} rx={2.5} fill="#76AEDF" />
            {/* Big fluffy fox ears */}
            <Path d="M13,30 L15,9 L28,21 Z" fill="#F59F72" stroke="#D97343" strokeWidth={1.4} strokeLinejoin="round" />
            <Path d="M51,30 L49,9 L36,21 Z" fill="#F59F72" stroke="#D97343" strokeWidth={1.4} strokeLinejoin="round" />
            <Path d="M16.5,26 L17.5,14 L25,21 Z" fill="#FFE6D8" />
            <Path d="M47.5,26 L46.5,14 L39,21 Z" fill="#FFE6D8" />
            {/* Head */}
            <Ellipse cx={32} cy={34} rx={18.5} ry={15} fill="#F59F72" />
            {/* Cream cheek fur */}
            <Path d="M14,35 Q23,49 32,49 Q41,49 50,35 Q41,38 32,33 Q23,38 14,35 Z" fill="#FFF7F0" />
            <Ellipse cx={19.5} cy={38} rx={3.5} ry={1.9} fill="#F08080" opacity={0.55} />
            <Ellipse cx={44.5} cy={38} rx={3.5} ry={1.9} fill="#F08080" opacity={0.55} />
            <KawaiiEyes leftX={24.5} rightX={39.5} y={33} r={3.1} />
            <Circle cx={32} cy={37.5} r={2.2} fill="#2A1F24" />
            <Path d="M29,40.5 Q32,43 35,40.5" stroke="#4A322D" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          </>
        ) : id === 'owl' ? (
          <>
            {/* Chubby owl body */}
            <Ellipse cx={32} cy={46} rx={18} ry={19} fill="#76B0E8" />
            <Ellipse cx={32} cy={48} rx={12.5} ry={14} fill="#EEF6FF" />
            {/* Feather tufts */}
            <Path d="M15,21 L18,12 L25,18 Z" fill="#5D98D4" />
            <Path d="M49,21 L46,12 L39,18 Z" fill="#5D98D4" />
            {/* Head */}
            <Ellipse cx={32} cy={31} rx={17.5} ry={14.5} fill="#8CC0F0" />
            {/* White eye masks */}
            <Circle cx={24.5} cy={31} r={7.2} fill="#FFFFFF" />
            <Circle cx={39.5} cy={31} r={7.2} fill="#FFFFFF" />
            <KawaiiEyes leftX={24.5} rightX={39.5} y={31} r={3.3} />
            {/* Cute beak */}
            <Path d="M29.5,35.5 L34.5,35.5 L32,40 Z" fill="#F2B857" />
            <Ellipse cx={18.5} cy={36.5} rx={3} ry={1.8} fill="#F294AC" opacity={0.55} />
            <Ellipse cx={45.5} cy={36.5} rx={3} ry={1.8} fill="#F294AC" opacity={0.55} />
          </>
        ) : id === 'bear' ? (
          <>
            {/* Body + heart patch */}
            <Ellipse cx={32} cy={59} rx={16.5} ry={13} fill="#D9A878" />
            <Circle cx={32} cy={55} r={5.5} fill="#FFF2E2" />
            {/* Round bear ears */}
            <Circle cx={16.5} cy={20} r={6.5} fill="#E8BC8A" />
            <Circle cx={16.5} cy={20} r={3.6} fill="#F7D7BE" />
            <Circle cx={47.5} cy={20} r={6.5} fill="#E8BC8A" />
            <Circle cx={47.5} cy={20} r={3.6} fill="#F7D7BE" />
            {/* Chubby head */}
            <Ellipse cx={32} cy={34.5} rx={18.5} ry={15.5} fill="#E8BC8A" />
            {/* Muzzle */}
            <Ellipse cx={32} cy={38} rx={7.2} ry={5.4} fill="#FFF5EA" />
            <Ellipse cx={19.5} cy={36.5} rx={3.5} ry={2} fill="#F28A9E" opacity={0.6} />
            <Ellipse cx={44.5} cy={36.5} rx={3.5} ry={2} fill="#F28A9E" opacity={0.6} />
            <KawaiiEyes leftX={24.2} rightX={39.8} y={32.5} r={3} />
            <Ellipse cx={32} cy={36.5} rx={2.4} ry={1.7} fill="#3D2B22" />
            <Path d="M29.2,39.5 Q32,42 34.8,39.5" stroke="#3D2B22" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          </>
        ) : id === 'bunny' ? (
          <>
            {/* Body + little sprout */}
            <Ellipse cx={32} cy={59} rx={15.5} ry={12.5} fill="#EDE5FF" />
            <Path d="M23,50 Q32,54 41,50" stroke="#A78BFA" strokeWidth={3.5} fill="none" strokeLinecap="round" />
            {/* Tall floppy bunny ears */}
            <Ellipse cx={23} cy={17} rx={5.2} ry={12} transform="rotate(-10 23 17)" fill="#F7F2FF" />
            <Ellipse cx={23} cy={17.5} rx={2.7} ry={8} transform="rotate(-10 23 17.5)" fill="#F4B2C8" />
            <Ellipse cx={41} cy={17} rx={5.2} ry={12} transform="rotate(10 41 17)" fill="#F7F2FF" />
            <Ellipse cx={41} cy={17.5} rx={2.7} ry={8} transform="rotate(10 41 17.5)" fill="#F4B2C8" />
            {/* Head */}
            <Ellipse cx={32} cy={36} rx={17.5} ry={14.5} fill="#FAF7FF" />
            <Ellipse cx={20} cy={39} rx={3.5} ry={2} fill="#F49CB8" opacity={0.65} />
            <Ellipse cx={44} cy={39} rx={3.5} ry={2} fill="#F49CB8" opacity={0.65} />
            <KawaiiEyes leftX={24.8} rightX={39.2} y={35} r={3.1} />
            <Ellipse cx={32} cy={38.2} rx={1.8} ry={1.3} fill="#F07898" />
            <Path d="M29,40.4 Q30.5,42.3 32,40.4 Q33.5,42.3 35,40.4" stroke="#46385C" strokeWidth={1.5} fill="none" strokeLinecap="round" />
          </>
        ) : (
          <>
            {/* Panda body + bamboo leaf */}
            <Ellipse cx={32} cy={59} rx={16.5} ry={13} fill="#252932" />
            <Ellipse cx={32} cy={58} rx={9.5} ry={9} fill="#FFFFFF" />
            {/* Panda ears */}
            <Circle cx={16.5} cy={20} r={6.2} fill="#252932" />
            <Circle cx={47.5} cy={20} r={6.2} fill="#252932" />
            {/* Head */}
            <Ellipse cx={32} cy={34.5} rx={18.5} ry={15.5} fill="#FFFFFF" />
            {/* Panda eye patches */}
            <Ellipse cx={24} cy={33.5} rx={5.2} ry={6.2} transform="rotate(-14 24 33.5)" fill="#252932" />
            <Ellipse cx={40} cy={33.5} rx={5.2} ry={6.2} transform="rotate(14 40 33.5)" fill="#252932" />
            {/* Glossy eyes inside patches */}
            <Circle cx={24.5} cy={33} r={2.2} fill="#FFFFFF" />
            <Circle cx={39.5} cy={33} r={2.2} fill="#FFFFFF" />
            <Circle cx={24.5} cy={33} r={1.3} fill="#181A20" />
            <Circle cx={39.5} cy={33} r={1.3} fill="#181A20" />
            <Circle cx={23.9} cy={32.3} r={0.6} fill="#FFFFFF" />
            <Circle cx={38.9} cy={32.3} r={0.6} fill="#FFFFFF" />
            <Ellipse cx={18.5} cy={39} rx={3.3} ry={1.8} fill="#F494AA" opacity={0.7} />
            <Ellipse cx={45.5} cy={39} rx={3.3} ry={1.8} fill="#F494AA" opacity={0.7} />
            <Ellipse cx={32} cy={37.5} rx={2.2} ry={1.5} fill="#252932" />
            <Path d="M29,40.2 Q32,42.5 35,40.2" stroke="#252932" strokeWidth={1.6} fill="none" strokeLinecap="round" />
          </>
        )}
      </G>

      {/* Outer crisp ring */}
      <Circle
        cx={32}
        cy={32}
        r={29.5}
        fill="none"
        stroke={preset.accent}
        strokeWidth={2.2}
      />
    </Svg>
  );
}
