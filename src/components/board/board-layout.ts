import {
  type MatchState,
  type PawnState,
  type PlayerColor,
  FINISH_PROGRESS,
  SAFE_TILES,
  START_TILES,
  TRACK_LENGTH,
  YARD_PROGRESS,
  getHomeColumnIndex,
  getOuterTile,
} from '@/engine';

export const BOARD_GRID_SIZE = 15;
export const CELL_SIZE_NORM = 1 / BOARD_GRID_SIZE;

export interface BoardPoint {
  readonly x: number;
  readonly y: number;
}

export interface GridCell {
  readonly col: number;
  readonly row: number;
}

export interface BoardPawnLayout {
  readonly pawnId: string;
  readonly playerId: string;
  readonly color: PlayerColor;
  readonly slotIndex: number;
  readonly progress: number;
  readonly x: number;
  readonly y: number;
  readonly scale: number;
  readonly zIndex: number;
  readonly isSelectable: boolean;
  readonly stackSize: number;
  readonly stackIndex: number;
}

function cellCenter(col: number, row: number): BoardPoint {
  return {
    x: (col + 0.5) / BOARD_GRID_SIZE,
    y: (row + 0.5) / BOARD_GRID_SIZE,
  };
}

export function toGridCell(point: BoardPoint): GridCell {
  return {
    col: Math.floor(point.x * BOARD_GRID_SIZE),
    row: Math.floor(point.y * BOARD_GRID_SIZE),
  };
}

const OUTER_TILE_CELLS: readonly GridCell[] = [
  // Red start (0) heading up the left side of the bottom arm
  { col: 6, row: 13 },
  { col: 6, row: 12 },
  { col: 6, row: 11 },
  { col: 6, row: 10 },
  { col: 6, row: 9 },
  // Left arm bottom row (5..10), star at 8 = (2,8)
  { col: 5, row: 8 },
  { col: 4, row: 8 },
  { col: 3, row: 8 },
  { col: 2, row: 8 },
  { col: 1, row: 8 },
  { col: 0, row: 8 },
  // Turn around left edge (11..12)
  { col: 0, row: 7 },
  { col: 0, row: 6 },
  // Green start (13) heading right along top row of left arm
  { col: 1, row: 6 },
  { col: 2, row: 6 },
  { col: 3, row: 6 },
  { col: 4, row: 6 },
  { col: 5, row: 6 },
  // Top arm left column (18..23), star at 21 = (6,2)
  { col: 6, row: 5 },
  { col: 6, row: 4 },
  { col: 6, row: 3 },
  { col: 6, row: 2 },
  { col: 6, row: 1 },
  { col: 6, row: 0 },
  // Turn around top edge (24..25)
  { col: 7, row: 0 },
  { col: 8, row: 0 },
  // Yellow start (26) heading down right column of top arm
  { col: 8, row: 1 },
  { col: 8, row: 2 },
  { col: 8, row: 3 },
  { col: 8, row: 4 },
  { col: 8, row: 5 },
  // Right arm top row (31..36), star at 34 = (12,6)
  { col: 9, row: 6 },
  { col: 10, row: 6 },
  { col: 11, row: 6 },
  { col: 12, row: 6 },
  { col: 13, row: 6 },
  { col: 14, row: 6 },
  // Turn around right edge (37..38)
  { col: 14, row: 7 },
  { col: 14, row: 8 },
  // Blue start (39) heading left along bottom row of right arm
  { col: 13, row: 8 },
  { col: 12, row: 8 },
  { col: 11, row: 8 },
  { col: 10, row: 8 },
  { col: 9, row: 8 },
  // Bottom arm right column (44..49), star at 47 = (8,12)
  { col: 8, row: 9 },
  { col: 8, row: 10 },
  { col: 8, row: 11 },
  { col: 8, row: 12 },
  { col: 8, row: 13 },
  { col: 8, row: 14 },
  // Turn around bottom edge back toward red start (50..51)
  { col: 7, row: 14 },
  { col: 6, row: 14 },
];

export const OUTER_TILE_COORDS: readonly BoardPoint[] = OUTER_TILE_CELLS.map((cell) =>
  cellCenter(cell.col, cell.row)
);

export const HOME_COLUMN_COORDS: Readonly<Record<PlayerColor, readonly BoardPoint[]>> = {
  red: [
    cellCenter(7, 13),
    cellCenter(7, 12),
    cellCenter(7, 11),
    cellCenter(7, 10),
    cellCenter(7, 9),
  ],
  green: [
    cellCenter(1, 7),
    cellCenter(2, 7),
    cellCenter(3, 7),
    cellCenter(4, 7),
    cellCenter(5, 7),
  ],
  yellow: [
    cellCenter(7, 1),
    cellCenter(7, 2),
    cellCenter(7, 3),
    cellCenter(7, 4),
    cellCenter(7, 5),
  ],
  blue: [
    cellCenter(13, 7),
    cellCenter(12, 7),
    cellCenter(11, 7),
    cellCenter(10, 7),
    cellCenter(9, 7),
  ],
};

function yardSlots(startCol: number, startRow: number): readonly BoardPoint[] {
  return [
    { x: (startCol + 2.0) / BOARD_GRID_SIZE, y: (startRow + 2.0) / BOARD_GRID_SIZE },
    { x: (startCol + 4.0) / BOARD_GRID_SIZE, y: (startRow + 2.0) / BOARD_GRID_SIZE },
    { x: (startCol + 2.0) / BOARD_GRID_SIZE, y: (startRow + 4.0) / BOARD_GRID_SIZE },
    { x: (startCol + 4.0) / BOARD_GRID_SIZE, y: (startRow + 4.0) / BOARD_GRID_SIZE },
  ];
}

// Red bottom-left, green top-left, yellow top-right, blue bottom-right.
export const YARD_SLOT_COORDS: Readonly<Record<PlayerColor, readonly BoardPoint[]>> = {
  red: yardSlots(0, 9),
  green: yardSlots(0, 0),
  yellow: yardSlots(9, 0),
  blue: yardSlots(9, 9),
};

export const FINISH_ZONE_COORDS: Readonly<Record<PlayerColor, BoardPoint>> = {
  red: { x: 7.5 / BOARD_GRID_SIZE, y: 8.45 / BOARD_GRID_SIZE },
  green: { x: 6.55 / BOARD_GRID_SIZE, y: 7.5 / BOARD_GRID_SIZE },
  yellow: { x: 7.5 / BOARD_GRID_SIZE, y: 6.55 / BOARD_GRID_SIZE },
  blue: { x: 8.45 / BOARD_GRID_SIZE, y: 7.5 / BOARD_GRID_SIZE },
};

const START_TILE_SET = new Set<number>(Object.values(START_TILES));
export const SAFE_STAR_TILES: readonly number[] = SAFE_TILES.filter(
  (tile) => !START_TILE_SET.has(tile)
);

export const START_ARROW_ROTATION_DEG: Readonly<Record<PlayerColor, number>> = {
  red: -90,
  green: 0,
  yellow: 90,
  blue: 180,
};

export function getPawnBasePosition(
  color: PlayerColor,
  slotIndex: number,
  progress: number
): BoardPoint {
  if (progress === YARD_PROGRESS) {
    const slots = YARD_SLOT_COORDS[color];
    return slots[Math.max(0, Math.min(slots.length - 1, slotIndex))];
  }
  if (progress === FINISH_PROGRESS) {
    return FINISH_ZONE_COORDS[color];
  }
  const homeIdx = getHomeColumnIndex(progress);
  if (homeIdx !== null) {
    return HOME_COLUMN_COORDS[color][homeIdx];
  }
  const outerTile = getOuterTile(color, progress);
  if (outerTile !== null) {
    return OUTER_TILE_COORDS[outerTile];
  }
  return FINISH_ZONE_COORDS[color];
}

export function getMoveWaypoints(
  color: PlayerColor,
  slotIndex: number,
  fromProgress: number,
  toProgress: number
): readonly BoardPoint[] {
  if (toProgress === YARD_PROGRESS) {
    return [getPawnBasePosition(color, slotIndex, YARD_PROGRESS)];
  }
  if (fromProgress === YARD_PROGRESS && toProgress >= 0) {
    const waypoints: BoardPoint[] = [];
    for (let step = 0; step <= toProgress; step++) {
      waypoints.push(getPawnBasePosition(color, slotIndex, step));
    }
    return waypoints;
  }
  if (toProgress > fromProgress) {
    const waypoints: BoardPoint[] = [];
    for (let step = fromProgress + 1; step <= toProgress; step++) {
      waypoints.push(getPawnBasePosition(color, slotIndex, step));
    }
    return waypoints;
  }
  return [getPawnBasePosition(color, slotIndex, toProgress)];
}

/** Reverse outer-track waypoints from a captured tile back to the victim's start tile and yard slot. */
export function getCaptureRewindWaypoints(
  color: PlayerColor,
  slotIndex: number,
  capturedTile: number
): readonly BoardPoint[] {
  const fromProgress = (capturedTile - START_TILES[color] + TRACK_LENGTH) % TRACK_LENGTH;
  const waypoints: BoardPoint[] = [];
  // Sample cleanly if the rewind distance is long so reverse motion stays crisp and smooth.
  const stride = fromProgress > 18 ? 3 : fromProgress > 10 ? 2 : 1;
  for (let step = fromProgress - stride; step > 0; step -= stride) {
    waypoints.push(getPawnBasePosition(color, slotIndex, step));
  }
  if (fromProgress > 0) {
    waypoints.push(getPawnBasePosition(color, slotIndex, 0));
  }
  waypoints.push(getPawnBasePosition(color, slotIndex, YARD_PROGRESS));
  return waypoints;
}

export function getPawnSlotIndex(pawn: PawnState, fallbackIndex: number): number {
  const match = /-(\d+)$/.exec(pawn.id);
  if (match) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed < 4) {
      return parsed;
    }
  }
  return fallbackIndex % 4;
}

function getStackKey(pawn: PawnState, slotIndex: number): string {
  if (pawn.progress === YARD_PROGRESS) {
    return `yard:${pawn.color}:${slotIndex}`;
  }
  if (pawn.progress === FINISH_PROGRESS) {
    return `finish:${pawn.color}`;
  }
  const homeIdx = getHomeColumnIndex(pawn.progress);
  if (homeIdx !== null) {
    return `home:${pawn.color}:${homeIdx}`;
  }
  const outerTile = getOuterTile(pawn.color, pawn.progress);
  return `outer:${outerTile ?? 0}`;
}

interface StackOffset {
  readonly dx: number;
  readonly dy: number;
  readonly scale: number;
}

function getStackOffset(index: number, count: number): StackOffset {
  if (count <= 1) {
    return { dx: 0, dy: 0, scale: 1 };
  }
  const spread = CELL_SIZE_NORM * (count === 2 ? 0.18 : count <= 4 ? 0.2 : 0.24);
  if (count === 2) {
    return {
      dx: index === 0 ? -spread : spread,
      dy: index === 0 ? -spread * 0.2 : spread * 0.2,
      scale: 0.82,
    };
  }
  if (count === 3) {
    const angles = [-Math.PI / 2, Math.PI / 6, (5 * Math.PI) / 6];
    const angle = angles[index] ?? 0;
    return {
      dx: Math.cos(angle) * spread,
      dy: Math.sin(angle) * spread,
      scale: 0.72,
    };
  }
  if (count === 4) {
    const corners: readonly (readonly [number, number])[] = [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ];
    const [cx, cy] = corners[index] ?? [0, 0];
    return { dx: cx * spread, dy: cy * spread, scale: 0.66 };
  }
  const angle = (2 * Math.PI * index) / count - Math.PI / 2;
  return {
    dx: Math.cos(angle) * spread,
    dy: Math.sin(angle) * spread,
    scale: Math.max(0.54, 0.72 - (count - 4) * 0.05),
  };
}

export function computeBoardPawnLayouts(
  state: MatchState,
  legalPawnIds: ReadonlySet<string>
): readonly BoardPawnLayout[] {
  const playerSlotCounts = new Map<string, number>();
  const enriched = state.pawns.map((pawn) => {
    const fallback = playerSlotCounts.get(pawn.playerId) ?? 0;
    playerSlotCounts.set(pawn.playerId, fallback + 1);
    const slotIndex = getPawnSlotIndex(pawn, fallback);
    const isSelectable = state.phase === 'awaiting_move' && legalPawnIds.has(pawn.id);
    const stackKey = getStackKey(pawn, slotIndex);
    return { pawn, slotIndex, isSelectable, stackKey };
  });

  const groups = new Map<string, typeof enriched>();
  for (const item of enriched) {
    const bucket = groups.get(item.stackKey);
    if (bucket) {
      bucket.push(item);
    } else {
      groups.set(item.stackKey, [item]);
    }
  }

  const layouts: BoardPawnLayout[] = [];
  for (const group of groups.values()) {
    // Stable sort so non-legal pawns render behind legal active-player pawns on safe tiles.
    const sorted = [...group].sort((a, b) => Number(a.isSelectable) - Number(b.isSelectable));
    const count = sorted.length;
    sorted.forEach((item, stackIndex) => {
      const base = getPawnBasePosition(item.pawn.color, item.slotIndex, item.pawn.progress);
      const offset = getStackOffset(stackIndex, count);
      const baseZ = Math.round(base.y * 100);
      layouts.push({
        pawnId: item.pawn.id,
        playerId: item.pawn.playerId,
        color: item.pawn.color,
        slotIndex: item.slotIndex,
        progress: item.pawn.progress,
        x: base.x + offset.dx,
        y: base.y + offset.dy,
        scale: offset.scale,
        zIndex: item.isSelectable ? 500 + stackIndex : baseZ + stackIndex,
        isSelectable: item.isSelectable,
        stackSize: count,
        stackIndex,
      });
    });
  }

  return layouts.sort((a, b) => a.zIndex - b.zIndex);
}
