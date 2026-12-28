import {
  FINISH_PROGRESS,
  HOME_COLUMN_LENGTH,
  HOME_COLUMN_START_PROGRESS,
  OUTER_TRACK_MAX_PROGRESS,
  SAFE_TILES,
  START_TILES,
  TRACK_LENGTH,
  YARD_PROGRESS,
  getDefaultSeatColors,
  getHomeColumnIndex,
  getOuterTile,
  isSafeTile,
} from './board';

describe('board geometry', () => {
  it('defines a 52-tile outer track with evenly spaced start tiles and 8 safe tiles', () => {
    expect(TRACK_LENGTH).toBe(52);
    expect(OUTER_TRACK_MAX_PROGRESS).toBe(50);
    expect(HOME_COLUMN_START_PROGRESS).toBe(51);
    expect(HOME_COLUMN_LENGTH).toBe(5);
    expect(FINISH_PROGRESS).toBe(56);
    expect(YARD_PROGRESS).toBe(-1);

    expect(START_TILES).toEqual({ red: 0, green: 13, yellow: 26, blue: 39 });
    expect(SAFE_TILES).toEqual([0, 8, 13, 21, 26, 34, 39, 47]);
    expect(new Set(SAFE_TILES).size).toBe(8);

    for (let tile = 0; tile < TRACK_LENGTH; tile += 1) {
      expect(isSafeTile(tile)).toBe(SAFE_TILES.includes(tile));
    }
    expect(isSafeTile(-1)).toBe(false);
    expect(isSafeTile(52)).toBe(false);
    expect(isSafeTile(0.5)).toBe(false);
  });

  it('wraps outer track progress 0..50 correctly for every color and excludes home/yard', () => {
    expect(getOuterTile('red', 0)).toBe(0);
    expect(getOuterTile('red', 50)).toBe(50);
    expect(getOuterTile('green', 0)).toBe(13);
    expect(getOuterTile('green', 38)).toBe(51);
    expect(getOuterTile('green', 39)).toBe(0);
    expect(getOuterTile('green', 50)).toBe(11);
    expect(getOuterTile('yellow', 0)).toBe(26);
    expect(getOuterTile('yellow', 50)).toBe(24);
    expect(getOuterTile('blue', 0)).toBe(39);
    expect(getOuterTile('blue', 50)).toBe(37);

    // Home-entry tile (start + 51) is never stepped on in the outer track.
    for (const color of ['red', 'green', 'yellow', 'blue'] as const) {
      const skipped = (START_TILES[color] + 51) % TRACK_LENGTH;
      const visited = Array.from({ length: 51 }, (_, progress) => getOuterTile(color, progress));
      expect(visited).not.toContain(skipped);
      expect(new Set(visited).size).toBe(51);
    }

    expect(getOuterTile('red', YARD_PROGRESS)).toBeNull();
    expect(getOuterTile('red', 51)).toBeNull();
    expect(getOuterTile('red', FINISH_PROGRESS)).toBeNull();
    expect(getOuterTile('red', 1.5)).toBeNull();
  });

  it('maps home-column progress 51..55 to indices 0..4 and rejects other values', () => {
    expect(getHomeColumnIndex(50)).toBeNull();
    expect(getHomeColumnIndex(51)).toBe(0);
    expect(getHomeColumnIndex(52)).toBe(1);
    expect(getHomeColumnIndex(55)).toBe(4);
    expect(getHomeColumnIndex(56)).toBeNull();
    expect(getHomeColumnIndex(YARD_PROGRESS)).toBeNull();
    expect(getHomeColumnIndex(52.5)).toBeNull();
  });

  it('returns opposite seat colors for 2 players and clockwise defaults for 3 and 4', () => {
    expect(getDefaultSeatColors(2)).toEqual(['red', 'yellow']);
    expect(getDefaultSeatColors(3)).toEqual(['red', 'green', 'yellow']);
    expect(getDefaultSeatColors(4)).toEqual(['red', 'green', 'yellow', 'blue']);
  });
});
