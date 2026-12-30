import { memo } from 'react';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';

import type { PlayerColor } from '@/engine';
import { colors, playerPalette } from '@/theme/tokens';

export interface PawnGraphicProps {
  readonly color: PlayerColor;
  readonly size: number;
}

export const PawnGraphic = memo(function PawnGraphic({ color, size }: PawnGraphicProps) {
  const palette = playerPalette[color];
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessible={false}>
      {/* Grounded contact shadow */}
      <Ellipse cx={20} cy={32.5} rx={12.5} ry={4.8} fill="rgba(42, 33, 24, 0.28)" />
      {/* Base rim */}
      <Circle
        cx={20}
        cy={21.5}
        r={13.5}
        fill={palette.dark}
        stroke={colors.pawnRim}
        strokeWidth={2.4}
      />
      {/* Sculpted glossy dome */}
      <Circle cx={20} cy={18.5} r={12.2} fill={palette.fill} />
      {/* Inner recessed crown ring */}
      <Circle cx={20} cy={17.5} r={7.2} fill={palette.dark} opacity={0.28} />
      <Circle cx={20} cy={16.5} r={6.1} fill={palette.fill} />
      {/* Specular gloss highlight */}
      <Path
        d="M 12.2 14.2 C 13.8 9.2, 20.6 7.8, 25.5 10.6 C 21.8 10.6, 16.5 12.2, 12.2 14.2 Z"
        fill={colors.pawnGloss}
      />
      <Circle cx={15.6} cy={12.6} r={2.1} fill={colors.white} opacity={0.72} />
    </Svg>
  );
});
