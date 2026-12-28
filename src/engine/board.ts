import type { PlayerColor } from './types';

export const PLAYER_COLORS: readonly PlayerColor[] = ['red', 'green', 'yellow', 'blue'];
export const TRACK_LENGTH = 52;
export const OUTER_TRACK_MAX_PROGRESS = 50;
export const HOME_COLUMN_START_PROGRESS = 51;
export const HOME_COLUMN_LENGTH = 5;
export const FINISH_PROGRESS = 56;
export const YARD_PROGRESS = -1;
export const PAWNS_PER_PLAYER = 4;

export const START_TILES: Readonly<Record<PlayerColor, number>> = {
  red: 0,
  green: 13,
  yellow: 26,
  blue: 39,
};

export const SAFE_TILES: readonly number[] = [0, 8, 13, 21, 26, 34, 39, 47];

const SAFE_TILE_SET = new Set<number>(SAFE_TILES);

export function isSafeTile(tile: number): boolean {
  return Number.isInteger(tile) && SAFE_TILE_SET.has(tile);
}

export function getOuterTile(color: PlayerColor, progress: number): number | null {
  if (!Number.isInteger(progress) || progress < 0 || progress > OUTER_TRACK_MAX_PROGRESS) {
    return null;
  }
  return (START_TILES[color] + progress) % TRACK_LENGTH;
}

export function getHomeColumnIndex(progress: number): number | null {
  if (
    !Number.isInteger(progress) ||
    progress < HOME_COLUMN_START_PROGRESS ||
    progress >= FINISH_PROGRESS
  ) {
    return null;
  }
  return progress - HOME_COLUMN_START_PROGRESS;
}

export function getDefaultSeatColors(count: 2 | 3 | 4): readonly PlayerColor[] {
  if (count === 2) {
    return ['red', 'yellow'];
  }
  if (count === 3) {
    return ['red', 'green', 'yellow'];
  }
  return PLAYER_COLORS;
}
