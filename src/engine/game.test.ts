import { YARD_PROGRESS, getDefaultSeatColors } from './board';
import { createMatch } from './game';
import type { CreateMatchConfig, PlayerConfig } from './types';

function makePlayers(count: 2 | 3 | 4): PlayerConfig[] {
  const colors = getDefaultSeatColors(count);
  return colors.map((color, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    color,
    kind: index === 0 ? 'human' : 'cpu',
  }));
}

describe('createMatch', () => {
  it.each([2, 3, 4] as const)(
    'initializes a %i-player match with 4 yard pawns per player at awaiting_roll',
    (count) => {
      const players = makePlayers(count);
      const state = createMatch({ seed: 12345, players });

      expect(state.version).toBe(1);
      expect(state.seed).toBe(12345);
      expect(state.rngState).toBe(12345);
      expect(state.turnCount).toBe(0);
      expect(state.variantId).toBe('classic');
      expect(state.phase).toBe('awaiting_roll');
      expect(state.currentPlayerIndex).toBe(0);
      expect(state.lastRoll).toBeNull();
      expect(state.consecutiveSixes).toBe(0);
      expect(state.rankings).toEqual([]);
      expect(state.pendingPrompt).toBeNull();
      expect(state.pendingTurn).toBeNull();
      expect(state.players).toEqual(players);
      expect(state.pawns).toHaveLength(count * 4);

      for (const player of players) {
        const owned = state.pawns.filter((pawn) => pawn.playerId === player.id);
        expect(owned).toHaveLength(4);
        expect(new Set(owned.map((pawn) => pawn.id)).size).toBe(4);
        for (const pawn of owned) {
          expect(pawn.color).toBe(player.color);
          expect(pawn.progress).toBe(YARD_PROGRESS);
        }
      }
    }
  );

  it('trims player id, name, and custom variantId', () => {
    const state = createMatch({
      seed: 0,
      variantId: '  truth-or-dare  ',
      players: [
        { id: ' a ', name: '  Alice  ', color: 'red', kind: 'human' },
        { id: ' b ', name: '  Bob  ', color: 'yellow', kind: 'cpu' },
      ],
    });

    expect(state.variantId).toBe('truth-or-dare');
    expect(state.players[0]).toEqual({ id: 'a', name: 'Alice', color: 'red', kind: 'human' });
    expect(state.players[1]).toEqual({ id: 'b', name: 'Bob', color: 'yellow', kind: 'cpu' });
  });

  it('accepts maximum uint32 seed', () => {
    const state = createMatch({ seed: 0xffffffff, players: makePlayers(2) });
    expect(state.seed).toBe(0xffffffff);
    expect(state.rngState).toBe(0xffffffff);
  });

  it.each<[string, CreateMatchConfig]>([
    ['negative seed', { seed: -1, players: makePlayers(2) }],
    ['non-integer seed', { seed: 1.5, players: makePlayers(2) }],
    ['seed above uint32', { seed: 0x100000000, players: makePlayers(2) }],
    ['0 players', { seed: 1, players: [] }],
    ['1 player', { seed: 1, players: [makePlayers(2)[0]] }],
    [
      '5 players',
      {
        seed: 1,
        players: [
          ...makePlayers(4),
          { id: 'p5', name: 'Extra', color: 'red', kind: 'human' },
        ],
      },
    ],
    [
      'duplicate player ids',
      {
        seed: 1,
        players: [
          { id: 'same', name: 'A', color: 'red', kind: 'human' },
          { id: 'same', name: 'B', color: 'yellow', kind: 'cpu' },
        ],
      },
    ],
    [
      'duplicate colors',
      {
        seed: 1,
        players: [
          { id: 'p1', name: 'A', color: 'red', kind: 'human' },
          { id: 'p2', name: 'B', color: 'red', kind: 'cpu' },
        ],
      },
    ],
    [
      'empty trimmed name',
      {
        seed: 1,
        players: [
          { id: 'p1', name: '   ', color: 'red', kind: 'human' },
          { id: 'p2', name: 'B', color: 'yellow', kind: 'cpu' },
        ],
      },
    ],
    [
      'empty trimmed id',
      {
        seed: 1,
        players: [
          { id: '  ', name: 'A', color: 'red', kind: 'human' },
          { id: 'p2', name: 'B', color: 'yellow', kind: 'cpu' },
        ],
      },
    ],
    [
      'invalid color',
      {
        seed: 1,
        players: [
          { id: 'p1', name: 'A', color: 'purple' as never, kind: 'human' },
          { id: 'p2', name: 'B', color: 'yellow', kind: 'cpu' },
        ],
      },
    ],
    [
      'invalid kind',
      {
        seed: 1,
        players: [
          { id: 'p1', name: 'A', color: 'red', kind: 'bot' as never },
          { id: 'p2', name: 'B', color: 'yellow', kind: 'cpu' },
        ],
      },
    ],
    ['empty variantId', { seed: 1, variantId: '   ', players: makePlayers(2) }],
  ])('rejects invalid config: %s', (_label, config) => {
    expect(() => createMatch(config)).toThrow(RangeError);
  });
});
