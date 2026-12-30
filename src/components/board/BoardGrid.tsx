import { memo } from 'react';
import Svg, { Circle, G, Line, Path, Polygon, Rect } from 'react-native-svg';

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

const STAR_POINTS =
  '0,-0.33 0.088,-0.11 0.32,-0.095 0.145,0.055 0.2,0.285 0,0.16 -0.2,0.285 -0.145,0.055 -0.32,-0.095 -0.088,-0.11';

const YARD_ORIGINS = [
  { color: 'red' as const, col: 0, row: 9 },
  { color: 'green' as const, col: 0, row: 0 },
  { color: 'yellow' as const, col: 9, row: 0 },
  { color: 'blue' as const, col: 9, row: 9 },
];

// Directional entry arrow on the outer turning tile before each player's home column.
const HOME_ENTRY_ARROWS: readonly {
  readonly cx: number;
  readonly cy: number;
  readonly rot: number;
  readonly color: (typeof PLAYER_COLORS)[number];
}[] = [
  { cx: 7.5, cy: 14.5, rot: -90, color: 'red' },
  { cx: 0.5, cy: 7.5, rot: 0, color: 'green' },
  { cx: 7.5, cy: 0.5, rot: 90, color: 'yellow' },
  { cx: 14.5, cy: 7.5, rot: 180, color: 'blue' },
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
        rx={0.5}
        fill={colors.boardSurface}
      />

      {/* Four recessed player yards */}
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
            {/* Soft highlight edge along top of yard */}
            <Line
              x1={col + 0.14}
              y1={row + 0.14}
              x2={col + 5.86}
              y2={row + 0.14}
              stroke={colors.white}
              strokeWidth={0.08}
              opacity={0.28}
            />
            {/* Recessed inner cushion */}
            <Rect
              x={col + 0.66}
              y={row + 0.66}
              width={4.68}
              height={4.68}
              rx={0.72}
              fill={colors.boardSurface}
              stroke={palette.dark}
              strokeWidth={0.08}
              opacity={0.96}
            />
            <Rect
              x={col + 0.84}
              y={row + 0.84}
              width={4.32}
              height={4.32}
              rx={0.58}
              fill={palette.soft}
              opacity={0.35}
            />
            {slots.map((slot, index) => {
              const sx = slot.x * BOARD_GRID_SIZE;
              const sy = slot.y * BOARD_GRID_SIZE;
              return (
                <G key={`slot-${color}-${index}`}>
                  <Circle
                    cx={sx}
                    cy={sy}
                    r={0.68}
                    fill={palette.soft}
                    stroke={palette.fill}
                    strokeWidth={0.09}
                  />
                  <Circle
                    cx={sx}
                    cy={sy}
                    r={0.44}
                    fill={colors.boardSurface}
                    stroke={palette.dark}
                    strokeWidth={0.03}
                    opacity={0.78}
                  />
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
            {/* Subtle top bevel on plain and safe tiles */}
            {!startColor ? (
              <Line
                x1={col + 0.08}
                y1={row + 0.08}
                x2={col + 0.92}
                y2={row + 0.08}
                stroke={colors.white}
                strokeWidth={0.04}
                opacity={0.65}
              />
            ) : null}
            {startColor ? (
              <G transform={`translate(${cx}, ${cy}) rotate(${START_ARROW_ROTATION_DEG[startColor]})`}>
                <Path
                  d="M -0.23 -0.19 L 0.25 0 L -0.23 0.19 L -0.11 0 Z"
                  fill={colors.white}
                  opacity={0.94}
                />
              </G>
            ) : null}
            {isStar ? (
              <G transform={`translate(${cx}, ${cy})`}>
                <Circle
                  cx={0}
                  cy={0}
                  r={0.39}
                  fill="none"
                  stroke={colors.safeStar}
                  strokeWidth={0.045}
                  opacity={0.42}
                />
                <Polygon
                  points={STAR_POINTS}
                  fill={colors.safeStar}
                  stroke={colors.boardFrameDark}
                  strokeWidth={0.03}
                  opacity={0.95}
                />
              </G>
            ) : null}
          </G>
        );
      })}

      {/* Four directional entry arrows leading into home columns */}
      {HOME_ENTRY_ARROWS.map(({ cx, cy, rot, color }) => (
        <G key={`entry-${color}`} transform={`translate(${cx}, ${cy}) rotate(${rot})`}>
          <Path
            d="M -0.19 -0.22 L 0.24 0 L -0.19 0.22 L -0.07 0 Z"
            fill={playerPalette[color].fill}
            opacity={0.88}
          />
        </G>
      ))}

      {/* Four 5-tile colored home columns */}
      {PLAYER_COLORS.map((color) => {
        const palette = playerPalette[color];
        return HOME_COLUMN_COORDS[color].map((point, idx) => {
          const { col, row } = toGridCell(point);
          return (
            <G key={`home-${color}-${idx}`}>
              <Rect
                x={col}
                y={row}
                width={1}
                height={1}
                fill={palette.fill}
                stroke={colors.tileStroke}
                strokeWidth={0.055}
              />
              <Line
                x1={col + 0.1}
                y1={row + 0.1}
                x2={col + 0.9}
                y2={row + 0.1}
                stroke={colors.white}
                strokeWidth={0.045}
                opacity={0.32}
              />
            </G>
          );
        });
      })}

      {/* Center finish zone (faceted colored triangles + embossed gold crown medallion) */}
      <G>
        <Rect x={6} y={6} width={3} height={3} fill={colors.boardSurface} />
        <Polygon points="6,9 9,9 7.5,7.5" fill={colors.red} stroke={colors.white} strokeWidth={0.045} />
        <Polygon points="6,6 6,9 7.5,7.5" fill={colors.green} stroke={colors.white} strokeWidth={0.045} />
        <Polygon points="6,6 9,6 7.5,7.5" fill={colors.yellow} stroke={colors.white} strokeWidth={0.045} />
        <Polygon points="9,6 9,9 7.5,7.5" fill={colors.blue} stroke={colors.white} strokeWidth={0.045} />
        <Circle
          cx={7.5}
          cy={7.5}
          r={0.58}
          fill={colors.crownGoldDark}
          opacity={0.95}
        />
        <Circle
          cx={7.5}
          cy={7.47}
          r={0.48}
          fill={colors.crownGold}
          stroke={colors.white}
          strokeWidth={0.05}
        />
        <Polygon
          points="7.21,7.67 7.21,7.34 7.36,7.49 7.5,7.25 7.64,7.49 7.79,7.34 7.79,7.67"
          fill={colors.white}
        />
      </G>

      {/* Outer crisp inner border */}
      <Rect
        x={0.04}
        y={0.04}
        width={BOARD_GRID_SIZE - 0.08}
        height={BOARD_GRID_SIZE - 0.08}
        rx={0.46}
        fill="none"
        stroke={colors.boardFrameDark}
        strokeWidth={0.09}
      />
    </Svg>
  );
}

export const BoardGrid = memo(BoardGridInner);
