import { memo } from 'react';
import Svg, { Circle, G, Path, Polygon, Rect } from 'react-native-svg';

import { PLAYER_COLORS, START_TILES } from '@/engine';
import { colors, playerPalette } from '@/theme/tokens';

import {
  BOARD_GRID_SIZE,
  HOME_COLUMN_COORDS,
  OUTER_TILE_COORDS,
  SAFE_STAR_TILES,
  START_ARROW_ROTATION_DEG,
  YARD_SLOT_COORDS,
  toGridCell,
} from './board-layout';

export interface BoardGridProps {
  readonly size: number;
}

const STAR_POINTS = '0,-0.32 0.085,-0.11 0.31,-0.095 0.14,0.05 0.195,0.275 0,0.155 -0.195,0.275 -0.14,0.05 -0.31,-0.095 -0.085,-0.11';

const YARD_ORIGINS = [
  { color: 'red' as const, col: 0, row: 9 },
  { color: 'green' as const, col: 0, row: 0 },
  { color: 'yellow' as const, col: 9, row: 0 },
  { color: 'blue' as const, col: 9, row: 9 },
];

const START_TILE_COLOR_MAP = new Map<number, (typeof PLAYER_COLORS)[number]>(
  PLAYER_COLORS.map((color) => [START_TILES[color], color])
);

const SAFE_STAR_SET = new Set<number>(SAFE_STAR_TILES);

function BoardGridInner({ size }: BoardGridProps) {
  return (
    <Svg
      width={size}
      height={size}
      viewBox={`0 0 ${BOARD_GRID_SIZE} ${BOARD_GRID_SIZE}`}
      accessible={false}
    >
      {/* Warm board base */}
      <Rect
        x={0}
        y={0}
        width={BOARD_GRID_SIZE}
        height={BOARD_GRID_SIZE}
        rx={0.55}
        fill={colors.boardSurface}
      />

      {/* Four player yards */}
      {YARD_ORIGINS.map(({ color, col, row }) => {
        const palette = playerPalette[color];
        const slots = YARD_SLOT_COORDS[color];
        return (
          <G key={`yard-${color}`}>
            <Rect
              x={col}
              y={row}
              width={6}
              height={6}
              fill={palette.fill}
              stroke={palette.dark}
              strokeWidth={0.08}
            />
            <Rect
              x={col + 0.72}
              y={row + 0.72}
              width={4.56}
              height={4.56}
              rx={0.65}
              fill={colors.boardSurface}
              stroke={palette.soft}
              strokeWidth={0.12}
            />
            {slots.map((slot, index) => {
              const sx = slot.x * BOARD_GRID_SIZE;
              const sy = slot.y * BOARD_GRID_SIZE;
              return (
                <G key={`slot-${color}-${index}`}>
                  <Circle
                    cx={sx}
                    cy={sy}
                    r={0.66}
                    fill={palette.soft}
                    stroke={palette.fill}
                    strokeWidth={0.09}
                  />
                  <Circle cx={sx} cy={sy} r={0.34} fill={colors.boardSurface} opacity={0.65} />
                </G>
              );
            })}
          </G>
        );
      })}

      {/* 52 outer track tiles */}
      {OUTER_TILE_COORDS.map((point, tileIndex) => {
        const { col, row } = toGridCell(point);
        const startColor = START_TILE_COLOR_MAP.get(tileIndex);
        const isStar = SAFE_STAR_SET.has(tileIndex);
        const cx = col + 0.5;
        const cy = row + 0.5;
        const fill = startColor
          ? playerPalette[startColor].fill
          : isStar
            ? colors.safeTileTint
            : colors.boardSurface;

        return (
          <G key={`tile-${tileIndex}`}>
            <Rect
              x={col}
              y={row}
              width={1}
              height={1}
              fill={fill}
              stroke={colors.tileStroke}
              strokeWidth={0.055}
            />
            {startColor ? (
              <G transform={`translate(${cx}, ${cy}) rotate(${START_ARROW_ROTATION_DEG[startColor]})`}>
                <Path
                  d="M -0.22 -0.18 L 0.24 0 L -0.22 0.18 L -0.1 0 Z"
                  fill={colors.white}
                  opacity={0.92}
                />
              </G>
            ) : null}
            {isStar ? (
              <G transform={`translate(${cx}, ${cy})`}>
                <Polygon
                  points={STAR_POINTS}
                  fill={colors.safeStar}
                  stroke={colors.boardFrameDark}
                  strokeWidth={0.03}
                  opacity={0.9}
                />
              </G>
            ) : null}
          </G>
        );
      })}

      {/* Four 5-tile colored home columns */}
      {PLAYER_COLORS.map((color) => {
        const palette = playerPalette[color];
        return HOME_COLUMN_COORDS[color].map((point, idx) => {
          const { col, row } = toGridCell(point);
          return (
            <Rect
              key={`home-${color}-${idx}`}
              x={col}
              y={row}
              width={1}
              height={1}
              fill={palette.fill}
              stroke={colors.tileStroke}
              strokeWidth={0.055}
            />
          );
        });
      })}

      {/* Center finish zone (4 colored triangles + gold crown emblem) */}
      <G>
        <Rect x={6} y={6} width={3} height={3} fill={colors.boardSurface} />
        <Polygon points="6,9 9,9 7.5,7.5" fill={colors.red} stroke={colors.white} strokeWidth={0.04} />
        <Polygon points="6,6 6,9 7.5,7.5" fill={colors.green} stroke={colors.white} strokeWidth={0.04} />
        <Polygon points="6,6 9,6 7.5,7.5" fill={colors.yellow} stroke={colors.white} strokeWidth={0.04} />
        <Polygon points="9,6 9,9 7.5,7.5" fill={colors.blue} stroke={colors.white} strokeWidth={0.04} />
        <Circle
          cx={7.5}
          cy={7.5}
          r={0.5}
          fill={colors.crownGold}
          stroke={colors.crownGoldDark}
          strokeWidth={0.08}
        />
        <Polygon
          points="7.22,7.68 7.22,7.36 7.36,7.5 7.5,7.28 7.64,7.5 7.78,7.36 7.78,7.68"
          fill={colors.white}
        />
      </G>

      {/* Outer crisp inner border */}
      <Rect
        x={0.04}
        y={0.04}
        width={BOARD_GRID_SIZE - 0.08}
        height={BOARD_GRID_SIZE - 0.08}
        rx={0.52}
        fill="none"
        stroke={colors.boardFrameDark}
        strokeWidth={0.09}
      />
    </Svg>
  );
}

export const BoardGrid = memo(BoardGridInner);
