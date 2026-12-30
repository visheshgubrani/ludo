import { memo } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

import type { PlayerColor } from '@/engine';
import { colors, playerPalette } from '@/theme/tokens';

export interface PawnGraphicProps {
  readonly color: PlayerColor;
  readonly size: number;
}

/**
 * Sculpted 3D board-game pin/peg silhouette.
 * Cast shadow lives in a separate grounded layer inside PawnToken so it stays anchored during hops.
 */
export const PawnGraphic = memo(function PawnGraphic({ color, size }: PawnGraphicProps) {
  const palette = playerPalette[color];
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessible={false}>
      {/* Wide tapered pedestal base with crisp white contrast rim */}
      <Path
        d="M 8.5 31.5 C 8.5 26.2, 12.6 22.8, 15.6 17.4 L 24.4 17.4 C 27.4 22.8, 31.5 26.2, 31.5 31.5 C 31.5 35.4, 26.4 37, 20 37 C 13.6 37, 8.5 35.4, 8.5 31.5 Z"
        fill={palette.dark}
        stroke={colors.pawnRim}
        strokeWidth={2.2}
      />
      {/* Lit front body cone */}
      <Path
        d="M 11.2 31.2 C 11.5 26.6, 14.5 23.2, 16.9 18.6 L 23.1 18.6 C 25.5 23.2, 28.5 26.6, 28.8 31.2 C 28.8 33.8, 25 35, 20 35 C 15 35, 11.2 33.8, 11.2 31.2 Z"
        fill={palette.fill}
      />
      {/* Left specular sheen along the body */}
      <Path
        d="M 14.1 29.8 C 14.5 26.4, 16.4 23.5, 17.8 20.1 L 19.6 20.4 C 18.2 24.2, 16.9 27.1, 16.5 31 Z"
        fill={colors.pawnGloss}
      />
      {/* Collar shadow under spherical head */}
      <Path
        d="M 14.5 18.6 C 16 20.4, 24 20.4, 25.5 18.6 Z"
        fill={palette.dark}
        opacity={0.42}
      />
      {/* Spherical crown head with white rim */}
      <Circle
        cx={20}
        cy={12.4}
        r={8.4}
        fill={palette.dark}
        stroke={colors.pawnRim}
        strokeWidth={2.2}
      />
      <Circle cx={20} cy={11.8} r={7.2} fill={palette.fill} />
      {/* Crown glossy highlight */}
      <Path
        d="M 14.4 10.6 C 15.6 6.8, 20.8 5.8, 24.2 8.2 C 21.3 8.1, 17.6 9.1, 14.4 10.6 Z"
        fill={colors.pawnGloss}
      />
      <Circle cx={16.9} cy={9.1} r={1.85} fill={colors.white} opacity={0.82} />
    </Svg>
  );
});
