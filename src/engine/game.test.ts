import { FINISH_PROGRESS, HOME_COLUMN_START_PROGRESS, YARD_PROGRESS, getDefaultSeatColors } from './board';
import { createMatch, getLegalMoves, rollDice } from './game';
import type { CreateMatchConfig, MatchState, PlayerConfig } from './types';

function withNextRoll(state: MatchState, targetDie: number): MatchState {
  for (let i = 0; i < 500; i += 1) {
    // Spread candidates across the uint32 range so the LCG hits every die face quickly.
    const candidate = (Math.imul(i + 1, 2654435761) >>> 0);
    const probe = rollDice({ ...state, phase: 'awaiting_roll', rngState: candidate });
    if (
      probe.ok &&
      probe.events[0]?.type === 'dice_rolled' &&
      probe.events[0].value === targetDie
    ) {
      return { ...state, rngState: candidate };
    }
  }
  throw new Error(`Could not find RNG state for die ${targetDie}`);
}

function setPawnProgress(state: MatchState, pawnId: string, progress: number): MatchState {
  return {
    ...state,
    pawns: state.pawns.map((pawn) => (pawn.id === pawnId ? { ...pawn, progress } : pawn)),
  };
}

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

describe('rollDice and getLegalMoves', () => {
  it('produces identical die sequences for the same seed within 1..6 and never mutates input', () => {
    const initial = createMatch({ seed: 1337, players: makePlayers(2) });
    let first = initial;
    let second = createMatch({ seed: 1337, players: makePlayers(2) });
    const firstRolls: number[] = [];
    const secondRolls: number[] = [];

    for (let i = 0; i < 30; i += 1) {
      const r1 = rollDice({ ...first, phase: 'awaiting_roll' });
      const r2 = rollDice({ ...second, phase: 'awaiting_roll' });
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      if (!r1.ok || !r2.ok) {
        return;
      }
      expect(r1.state.lastRoll).toBeGreaterThanOrEqual(1);
      expect(r1.state.lastRoll).toBeLessThanOrEqual(6);
      firstRolls.push(r1.state.lastRoll as number);
      secondRolls.push(r2.state.lastRoll as number);
      first = r1.state;
      second = r2.state;
    }

    expect(firstRolls).toEqual(secondRolls);
    expect(new Set(firstRolls).size).toBeGreaterThan(1);
    expect(first.turnCount).toBe(30);
    expect(initial.turnCount).toBe(0);
    expect(initial.lastRoll).toBeNull();
    expect(initial.rngState).toBe(1337);
  });

  it('deploys yard pawns only on a 6 and skips turn with turn_skipped when no legal moves exist', () => {
    const initial = withNextRoll(createMatch({ seed: 1, players: makePlayers(2) }), 4);
    const result = rollDice(initial);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.phase).toBe('awaiting_roll');
    expect(result.state.turnCount).toBe(1);
    expect(result.state.lastRoll).toBe(4);
    expect(result.state.currentPlayerIndex).toBe(1);
    expect(result.state.consecutiveSixes).toBe(0);
    expect(result.events).toEqual([
      { type: 'dice_rolled', playerId: 'p1', value: 4 },
      { type: 'turn_skipped', playerId: 'p1', reason: 'no_legal_moves' },
      { type: 'turn_changed', previousPlayerId: 'p1', nextPlayerId: 'p2' },
    ]);
    expect(getLegalMoves(result.state)).toEqual([]);
  });

  it('enters awaiting_move and returns yard deploy moves on a 6', () => {
    const initial = withNextRoll(createMatch({ seed: 1, players: makePlayers(2) }), 6);
    const result = rollDice(initial);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.state.phase).toBe('awaiting_move');
    expect(result.state.lastRoll).toBe(6);
    expect(result.state.consecutiveSixes).toBe(1);
    expect(result.events).toEqual([{ type: 'dice_rolled', playerId: 'p1', value: 6 }]);

    const moves = getLegalMoves(result.state);
    expect(moves).toHaveLength(4);
    expect(moves[0]).toEqual({
      pawnId: 'red-0',
      fromProgress: YARD_PROGRESS,
      toProgress: 0,
      deploysFromYard: true,
      entersHomeColumn: false,
      finishesPawn: false,
      targetOuterTile: 0,
    });
  });

  it('excludes finished pawns and overshoots from getLegalMoves and computes home/finish flags', () => {
    let state = createMatch({ seed: 1, players: makePlayers(2) });
    state = setPawnProgress(state, 'red-0', 50);
    state = setPawnProgress(state, 'red-1', 53);
    state = setPawnProgress(state, 'red-2', 54);
    state = setPawnProgress(state, 'red-3', FINISH_PROGRESS);
    state = withNextRoll(state, 3);

    const rolled = rollDice(state);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) {
      return;
    }

    const moves = getLegalMoves(rolled.state);
    expect(moves).toEqual([
      {
        pawnId: 'red-0',
        fromProgress: 50,
        toProgress: HOME_COLUMN_START_PROGRESS + 2,
        deploysFromYard: false,
        entersHomeColumn: true,
        finishesPawn: false,
        targetOuterTile: null,
      },
      {
        pawnId: 'red-1',
        fromProgress: 53,
        toProgress: FINISH_PROGRESS,
        deploysFromYard: false,
        entersHomeColumn: false,
        finishesPawn: true,
        targetOuterTile: null,
      },
    ]);
  });

  it('resets consecutiveSixes and skips turn if a rolled 6 has no legal move', () => {
    let state = createMatch({ seed: 1, players: makePlayers(2) });
    state = setPawnProgress(state, 'red-0', 54);
    state = setPawnProgress(state, 'red-1', FINISH_PROGRESS);
    state = setPawnProgress(state, 'red-2', FINISH_PROGRESS);
    state = setPawnProgress(state, 'red-3', FINISH_PROGRESS);
    state = { ...state, consecutiveSixes: 1 };
    state = withNextRoll(state, 6);

    const rolled = rollDice(state);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) {
      return;
    }
    expect(rolled.state.phase).toBe('awaiting_roll');
    expect(rolled.state.consecutiveSixes).toBe(0);
    expect(rolled.state.currentPlayerIndex).toBe(1);
    expect(rolled.events).toEqual([
      { type: 'dice_rolled', playerId: 'p1', value: 6 },
      { type: 'turn_skipped', playerId: 'p1', reason: 'no_legal_moves' },
      { type: 'turn_changed', previousPlayerId: 'p1', nextPlayerId: 'p2' },
    ]);
  });

  it('forfeits the third consecutive 6 without moving pawns and advances turn', () => {
    let state = createMatch({ seed: 1, players: makePlayers(3) });
    state = setPawnProgress(state, 'red-0', 10);
    state = { ...state, consecutiveSixes: 2 };
    state = withNextRoll(state, 6);

    const rolled = rollDice(state);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) {
      return;
    }
    expect(rolled.state.phase).toBe('awaiting_roll');
    expect(rolled.state.consecutiveSixes).toBe(0);
    expect(rolled.state.currentPlayerIndex).toBe(1);
    expect(rolled.state.pawns.find((pawn) => pawn.id === 'red-0')?.progress).toBe(10);
    expect(rolled.events).toEqual([
      { type: 'dice_rolled', playerId: 'p1', value: 6 },
      { type: 'turn_forfeited', playerId: 'p1', reason: 'triple_six' },
      { type: 'turn_changed', previousPlayerId: 'p1', nextPlayerId: 'p2' },
    ]);
  });

  it('skips already-ranked players when advancing turns', () => {
    let state = createMatch({ seed: 1, players: makePlayers(3) });
    state = { ...state, rankings: ['p2'] };
    state = withNextRoll(state, 3);

    const rolled = rollDice(state);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) {
      return;
    }
    expect(rolled.state.currentPlayerIndex).toBe(2);
    expect(rolled.events).toContainEqual({
      type: 'turn_changed',
      previousPlayerId: 'p1',
      nextPlayerId: 'p3',
    });
  });

  it.each([
    ['finished match', 'finished', 'MATCH_FINISHED'],
    ['awaiting_move phase', 'awaiting_move', 'INVALID_PHASE'],
    ['awaiting_prompt phase', 'awaiting_prompt', 'INVALID_PHASE'],
  ] as const)('rejects rollDice on %s leaving input state unchanged', (_label, phase, error) => {
    const state = { ...createMatch({ seed: 1, players: makePlayers(2) }), phase };
    const result = rollDice(state);

    expect(result).toEqual({ ok: false, error, state });
  });
});
