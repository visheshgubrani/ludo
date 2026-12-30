import {
  FINISH_PROGRESS,
  HOME_COLUMN_LENGTH,
  HOME_COLUMN_START_PROGRESS,
  OUTER_TRACK_MAX_PROGRESS,
  PLAYER_COLORS,
  SAFE_TILES,
  START_TILES,
  TRACK_LENGTH,
  YARD_PROGRESS,
  createMatch,
  getOuterTile,
} from '@/engine';

import {
  BOARD_GRID_SIZE,
  FINISH_ZONE_COORDS,
  HOME_COLUMN_COORDS,
  OUTER_TILE_COORDS,
  YARD_SLOT_COORDS,
  computeBoardPawnLayouts,
  getCaptureRewindWaypoints,
  getMoveWaypoints,
  getPawnBasePosition,
  toGridCell,
} from './board-layout';

function createFourPlayerMatch() {
  return createMatch({
    seed: 1234,
    players: PLAYER_COLORS.map((color, idx) => ({
      id: `p${idx + 1}`,
      name: `Player ${idx + 1}`,
      color,
      kind: 'human' as const,
    })),
  });
}

describe('board-layout', () => {
  it('defines 52 unique, orthogonally adjacent outer tiles clockwise from red bottom-left', () => {
    expect(OUTER_TILE_COORDS).toHaveLength(TRACK_LENGTH);
    const seen = new Set<string>();

    for (let i = 0; i < TRACK_LENGTH; i++) {
      const point = OUTER_TILE_COORDS[i];
      expect(point.x).toBeGreaterThan(0);
      expect(point.x).toBeLessThan(1);
      expect(point.y).toBeGreaterThan(0);
      expect(point.y).toBeLessThan(1);

      const cell = toGridCell(point);
      const key = `${cell.col},${cell.row}`;
      expect(seen.has(key)).toBe(false);
      seen.add(key);

      const nextCell = toGridCell(OUTER_TILE_COORDS[(i + 1) % TRACK_LENGTH]);
      const manhattan = Math.abs(cell.col - nextCell.col) + Math.abs(cell.row - nextCell.row);
      // Either orthogonal neighbors (1) or diagonal corner turn between arm edges (2).
      expect(manhattan === 1 || manhattan === 2).toBe(true);
    }

    // Start positions: red bottom-left arm, green top-left, yellow top-right, blue bottom-right.
    expect(toGridCell(OUTER_TILE_COORDS[START_TILES.red])).toEqual({ col: 6, row: 13 });
    expect(toGridCell(OUTER_TILE_COORDS[START_TILES.green])).toEqual({ col: 1, row: 6 });
    expect(toGridCell(OUTER_TILE_COORDS[START_TILES.yellow])).toEqual({ col: 8, row: 1 });
    expect(toGridCell(OUTER_TILE_COORDS[START_TILES.blue])).toEqual({ col: 13, row: 8 });
  });

  it('places all 8 safe tiles on valid distinct outer track cells', () => {
    expect(SAFE_TILES).toHaveLength(8);
    expect(toGridCell(OUTER_TILE_COORDS[8])).toEqual({ col: 2, row: 8 });
    expect(toGridCell(OUTER_TILE_COORDS[21])).toEqual({ col: 6, row: 2 });
    expect(toGridCell(OUTER_TILE_COORDS[34])).toEqual({ col: 12, row: 6 });
    expect(toGridCell(OUTER_TILE_COORDS[47])).toEqual({ col: 8, row: 12 });
  });

  it('connects progress 50 to home column 51..55 seamlessly for every color', () => {
    for (const color of PLAYER_COLORS) {
      const home = HOME_COLUMN_COORDS[color];
      expect(home).toHaveLength(HOME_COLUMN_LENGTH);

      const lastOuterTile = getOuterTile(color, OUTER_TRACK_MAX_PROGRESS);
      expect(lastOuterTile).not.toBeNull();
      const entryCell = toGridCell(OUTER_TILE_COORDS[lastOuterTile!]);
      const firstHomeCell = toGridCell(home[0]);
      const manhattan =
        Math.abs(entryCell.col - firstHomeCell.col) + Math.abs(entryCell.row - firstHomeCell.row);
      expect(manhattan).toBe(1);

      for (let step = 0; step < HOME_COLUMN_LENGTH - 1; step++) {
        const current = toGridCell(home[step]);
        const next = toGridCell(home[step + 1]);
        expect(Math.abs(current.col - next.col) + Math.abs(current.row - next.row)).toBe(1);
      }

      const finish = FINISH_ZONE_COORDS[color];
      expect(finish.x).toBeGreaterThan(6 / BOARD_GRID_SIZE);
      expect(finish.x).toBeLessThan(9 / BOARD_GRID_SIZE);
      expect(finish.y).toBeGreaterThan(6 / BOARD_GRID_SIZE);
      expect(finish.y).toBeLessThan(9 / BOARD_GRID_SIZE);
    }
  });

  it('places 4 symmetric yard slots inside each quadrant corner', () => {
    for (const color of PLAYER_COLORS) {
      const slots = YARD_SLOT_COORDS[color];
      expect(slots).toHaveLength(4);
      const unique = new Set(slots.map((s) => `${s.x.toFixed(4)},${s.y.toFixed(4)}`));
      expect(unique.size).toBe(4);
    }

    // Red bottom-left, green top-left, yellow top-right, blue bottom-right.
    expect(YARD_SLOT_COORDS.red.every((p) => p.x < 0.4 && p.y > 0.6)).toBe(true);
    expect(YARD_SLOT_COORDS.green.every((p) => p.x < 0.4 && p.y < 0.4)).toBe(true);
    expect(YARD_SLOT_COORDS.yellow.every((p) => p.x > 0.6 && p.y < 0.4)).toBe(true);
    expect(YARD_SLOT_COORDS.blue.every((p) => p.x > 0.6 && p.y > 0.6)).toBe(true);
  });

  it('builds ordered waypoints for yard deploy, multi-step track move, finish, and capture return', () => {
    const deploy = getMoveWaypoints('red', 0, YARD_PROGRESS, 0);
    expect(deploy).toEqual([OUTER_TILE_COORDS[START_TILES.red]]);

    const trackMove = getMoveWaypoints('red', 0, 2, 6);
    expect(trackMove).toEqual([
      OUTER_TILE_COORDS[3],
      OUTER_TILE_COORDS[4],
      OUTER_TILE_COORDS[5],
      OUTER_TILE_COORDS[6],
    ]);

    const enterHomeAndFinish = getMoveWaypoints(
      'red',
      0,
      OUTER_TRACK_MAX_PROGRESS,
      FINISH_PROGRESS
    );
    expect(enterHomeAndFinish).toHaveLength(HOME_COLUMN_LENGTH + 1);
    expect(enterHomeAndFinish[0]).toEqual(HOME_COLUMN_COORDS.red[0]);
    expect(enterHomeAndFinish[enterHomeAndFinish.length - 1]).toEqual(FINISH_ZONE_COORDS.red);

    const captureReturn = getMoveWaypoints('green', 2, 10, YARD_PROGRESS);
    expect(captureReturn).toEqual([YARD_SLOT_COORDS.green[2]]);

    expect(getPawnBasePosition('yellow', 1, HOME_COLUMN_START_PROGRESS)).toEqual(
      HOME_COLUMN_COORDS.yellow[0]
    );
  });

  it('computes non-overlapping cluster offsets and reduced scale for 2, 3, and 4+ shared pawns', () => {
    const base = createFourPlayerMatch();
    const sharedTile = 8; // Safe tile on outer track
    const pawns = base.pawns.map((pawn) => {
      if (pawn.color === 'red' && pawn.id.endsWith('-0')) {
        return { ...pawn, progress: sharedTile };
      }
      if (pawn.color === 'green' && pawn.id.endsWith('-0')) {
        // green start is 13 -> progress 47 wraps to outer tile 8
        return { ...pawn, progress: 47 };
      }
      if (pawn.color === 'yellow' && pawn.id.endsWith('-0')) {
        // yellow start is 26 -> progress 34 wraps to outer tile 8
        return { ...pawn, progress: 34 };
      }
      if (pawn.color === 'blue' && pawn.id.endsWith('-0')) {
        // blue start is 39 -> progress 21 wraps to outer tile 8
        return { ...pawn, progress: 21 };
      }
      if (pawn.color === 'red' && pawn.id.endsWith('-1')) {
        return { ...pawn, progress: sharedTile };
      }
      return pawn;
    });

    const fiveStack = computeBoardPawnLayouts({ ...base, pawns }, new Set());
    const stacked = fiveStack.filter((item) => item.stackSize === 5);
    expect(stacked).toHaveLength(5);
    for (let i = 0; i < stacked.length; i++) {
      expect(stacked[i].scale).toBeLessThan(1);
      for (let j = i + 1; j < stacked.length; j++) {
        const dist = Math.hypot(stacked[i].x - stacked[j].x, stacked[i].y - stacked[j].y);
        expect(dist).toBeGreaterThan(0.01);
      }
    }

    // Two-pawn stack shrinks slightly and separates horizontally.
    const twoPawns = base.pawns.map((pawn) =>
      pawn.color === 'red' && (pawn.id.endsWith('-0') || pawn.id.endsWith('-1'))
        ? { ...pawn, progress: 4 }
        : pawn
    );
    const twoStack = computeBoardPawnLayouts({ ...base, pawns: twoPawns }, new Set()).filter(
      (item) => item.stackSize === 2
    );
    expect(twoStack).toHaveLength(2);
    expect(twoStack[0].scale).toBeLessThan(1);
    expect(Math.hypot(twoStack[0].x - twoStack[1].x, twoStack[0].y - twoStack[1].y)).toBeGreaterThan(
      0.015
    );
  });

  it('sorts legal active-player pawns above non-legal pawns sharing a safe tile', () => {
    const base = createFourPlayerMatch();
    const pawns = base.pawns.map((pawn) => {
      if (pawn.color === 'red' && pawn.id.endsWith('-0')) {
        return { ...pawn, progress: 8 };
      }
      if (pawn.color === 'green' && pawn.id.endsWith('-0')) {
        return { ...pawn, progress: 47 };
      }
      if (pawn.color === 'yellow' && pawn.id.endsWith('-0')) {
        return { ...pawn, progress: 34 };
      }
      return pawn;
    });

    const legalPawnId = pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!.id;
    const layouts = computeBoardPawnLayouts(
      { ...base, pawns, phase: 'awaiting_move', lastRoll: 3 },
      new Set([legalPawnId])
    );

    const legal = layouts.find((l) => l.pawnId === legalPawnId)!;
    const opponents = layouts.filter((l) => l.stackSize === 3 && l.pawnId !== legalPawnId);
    expect(legal.isSelectable).toBe(true);
    expect(opponents).toHaveLength(2);
    for (const opp of opponents) {
      expect(opp.isSelectable).toBe(false);
      expect(legal.zIndex).toBeGreaterThan(opp.zIndex);
    }
  });

  it('builds reverse outer-track rewind waypoints ending at the victim yard slot', () => {
    const waypoints = getCaptureRewindWaypoints('yellow', 2, 30);
    // Yellow starts at outer tile 26, so tile 30 is progress 4 -> returns past 3,2,1,0 then yard.
    expect(waypoints.length).toBeGreaterThanOrEqual(4);
    expect(waypoints[waypoints.length - 1]).toEqual(YARD_SLOT_COORDS.yellow[2]);
    expect(waypoints[waypoints.length - 2]).toEqual(OUTER_TILE_COORDS[26]);
  });
});
