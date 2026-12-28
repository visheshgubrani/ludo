import { FINISH_PROGRESS, getDefaultSeatColors } from './board';
import { applyMove, createMatch, resolvePrompt, rollDice } from './game';
import type { MatchState, PlayerConfig, VariantRules } from './types';
import { isMatchState } from './validate';

function makePlayers(count: 2 | 3 | 4): PlayerConfig[] {
  return getDefaultSeatColors(count).map((color, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    color,
    kind: index === 0 ? 'human' : 'cpu',
  }));
}

function withNextRoll(state: MatchState, targetDie: number): MatchState {
  for (let i = 0; i < 500; i += 1) {
    const candidate = Math.imul(i + 1, 2654435761) >>> 0;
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

function rollExact(state: MatchState, die: number): MatchState {
  const rolled = rollDice(withNextRoll(state, die));
  if (!rolled.ok) {
    throw new Error(`Expected roll to succeed, got ${rolled.error}`);
  }
  return rolled.state;
}

const promptVariant: VariantRules = {
  id: 'prompt-test',
  afterMove(state) {
    return {
      id: 'prompt-1',
      type: 'challenge',
      actorPlayerId: state.players[0].id,
      targetPlayerId: state.players[1].id,
      payload: { text: 'Sing a song', nested: { points: 2, flags: [true, null] } },
    };
  },
};

function makePausedState(count: 2 | 3 | 4): MatchState {
  const rolled = rollExact(createMatch({ seed: 42, players: makePlayers(count) }), 6);
  const moved = applyMove(rolled, 'red-0', promptVariant);
  if (!moved.ok) {
    throw new Error(`Expected paused move, got ${moved.error}`);
  }
  return moved.state;
}

function makeFinishedState(variant?: VariantRules): MatchState {
  let state = createMatch({ seed: 42, players: makePlayers(2) });
  state = {
    ...state,
    pawns: state.pawns.map((pawn) =>
      pawn.playerId === 'p1'
        ? { ...pawn, progress: pawn.id === 'red-3' ? 55 : FINISH_PROGRESS }
        : pawn
    ),
  };
  const rolled = rollExact(state, 1);
  const moved = applyMove(rolled, 'red-3', variant);
  if (!moved.ok) {
    throw new Error(`Expected finishing move, got ${moved.error}`);
  }
  return moved.state;
}

describe('isMatchState', () => {
  it.each([2, 3, 4] as const)(
    'accepts valid %i-player states in awaiting_roll, awaiting_move, and awaiting_prompt',
    (count) => {
      const initial = createMatch({ seed: 99, players: makePlayers(count) });
      const awaitingMove = rollExact(initial, 6);
      const paused = makePausedState(count);

      expect(isMatchState(initial)).toBe(true);
      expect(isMatchState(awaitingMove)).toBe(true);
      expect(isMatchState(paused)).toBe(true);
    }
  );

  it('accepts a valid finished match state', () => {
    expect(isMatchState(makeFinishedState())).toBe(true);
  });

  it('accepts and resumes a valid awaiting_prompt state emitted on the match-winning move', () => {
    const paused = makeFinishedState(promptVariant);
    expect(paused.phase).toBe('awaiting_prompt');
    expect(paused.rankings).toEqual(['p1', 'p2']);
    expect(paused.pendingTurn?.nextPhase).toBe('finished');
    expect(isMatchState(paused)).toBe(true);

    const restored: unknown = JSON.parse(JSON.stringify(paused));
    expect(isMatchState(restored)).toBe(true);
    if (!isMatchState(restored)) {
      return;
    }

    const resumed = resolvePrompt(
      restored,
      { promptId: 'prompt-1', actorPlayerId: 'p1', outcome: 'done' },
      promptVariant
    );
    expect(resumed.ok).toBe(true);
    if (resumed.ok) {
      expect(resumed.state.phase).toBe('finished');
      expect(resumed.state.rankings).toEqual(['p1', 'p2']);
      expect(isMatchState(resumed.state)).toBe(true);
    }
  });

  it('keeps serialized 4-player paused snapshots well under 50 KB JSON', () => {
    const paused = makePausedState(4);
    const json = JSON.stringify(paused);
    expect(json.length).toBeLessThan(50_000);
    expect(isMatchState(JSON.parse(json))).toBe(true);
  });

  it('rejects primitives, null, and earlier skeleton snapshots', () => {
    expect(isMatchState(null)).toBe(false);
    expect(isMatchState('bad')).toBe(false);
    expect(isMatchState(123)).toBe(false);
    expect(isMatchState({ seed: 1, rngState: 1, turnCount: 2, lastRoll: 4 })).toBe(false);
  });

  it.each<[string, (base: MatchState) => unknown]>([
    ['wrong version', (s) => ({ ...s, version: 2 })],
    ['seed above uint32', (s) => ({ ...s, seed: 0x100000000 })],
    ['negative rngState', (s) => ({ ...s, rngState: -1 })],
    ['negative turnCount', (s) => ({ ...s, turnCount: -1 })],
    ['empty variantId', (s) => ({ ...s, variantId: '  ' })],
    ['unknown phase', (s) => ({ ...s, phase: 'rolling' })],
    ['1 player', (s) => ({ ...s, players: [s.players[0]], pawns: s.pawns.slice(0, 4) })],
    [
      'duplicate player ids',
      (s) => ({
        ...s,
        players: [s.players[0], { ...s.players[1], id: s.players[0].id }],
      }),
    ],
    [
      'duplicate player colors',
      (s) => ({
        ...s,
        players: [s.players[0], { ...s.players[1], color: s.players[0].color }],
      }),
    ],
    [
      'empty player name',
      (s) => ({
        ...s,
        players: [{ ...s.players[0], name: ' ' }, s.players[1]],
      }),
    ],
    ['wrong pawn count', (s) => ({ ...s, pawns: s.pawns.slice(0, 7) })],
    [
      'duplicate pawn ids',
      (s) => ({
        ...s,
        pawns: s.pawns.map((pawn, index) => (index === 1 ? { ...pawn, id: s.pawns[0].id } : pawn)),
      }),
    ],
    [
      'mismatched pawn color',
      (s) => ({
        ...s,
        pawns: s.pawns.map((pawn, index) => (index === 0 ? { ...pawn, color: 'blue' } : pawn)),
      }),
    ],
    [
      'pawn progress below yard',
      (s) => ({
        ...s,
        pawns: s.pawns.map((pawn, index) => (index === 0 ? { ...pawn, progress: -2 } : pawn)),
      }),
    ],
    [
      'pawn progress above finish',
      (s) => ({
        ...s,
        pawns: s.pawns.map((pawn, index) => (index === 0 ? { ...pawn, progress: 57 } : pawn)),
      }),
    ],
    ['lastRoll out of range', (s) => ({ ...s, lastRoll: 7 })],
    ['awaiting_move with null lastRoll', (s) => ({ ...s, phase: 'awaiting_move', lastRoll: null })],
    ['consecutiveSixes equal to 3', (s) => ({ ...s, consecutiveSixes: 3 })],
    ['currentPlayerIndex out of range', (s) => ({ ...s, currentPlayerIndex: 2 })],
    [
      'finished player as currentPlayerIndex during active play',
      (s) => ({
        ...createMatch({ seed: 1, players: makePlayers(3) }),
        rankings: ['p1'],
        currentPlayerIndex: 0,
      }),
    ],
    ['duplicate rankings', (s) => ({ ...s, phase: 'finished', rankings: ['p1', 'p1'] })],
    ['finished phase with incomplete rankings', (s) => ({ ...s, phase: 'finished', rankings: ['p1'] })],
    ['active phase with full rankings', (s) => ({ ...s, rankings: ['p1', 'p2'] })],
    ['awaiting_prompt with null prompt', (s) => ({ ...s, phase: 'awaiting_prompt' })],
    [
      'non-prompt phase with non-null pendingPrompt',
      () => ({ ...makePausedState(2), phase: 'awaiting_roll' }),
    ],
    [
      'awaiting_prompt with non-JSON payload value',
      () => {
        const paused = makePausedState(2);
        return {
          ...paused,
          pendingPrompt: {
            ...paused.pendingPrompt!,
            payload: { bad: Number.NaN },
          },
        };
      },
    ],
    [
      'awaiting_prompt with unknown targetPlayerId',
      () => {
        const paused = makePausedState(2);
        return {
          ...paused,
          pendingPrompt: {
            ...paused.pendingPrompt!,
            targetPlayerId: 'ghost',
          },
        };
      },
    ],
    [
      'awaiting_prompt with invalid pendingTurn bonusRollReason',
      () => {
        const paused = makePausedState(2);
        return {
          ...paused,
          pendingTurn: {
            ...paused.pendingTurn!,
            bonusRollReason: 'magic' as never,
          },
        };
      },
    ],
    [
      'awaiting_move with zero legal moves',
      (s) => ({ ...s, phase: 'awaiting_move', lastRoll: 4 }),
    ],
    [
      'ranked player without all 4 pawns finished',
      () => ({
        ...createMatch({ seed: 1, players: makePlayers(3) }),
        rankings: ['p1'],
        currentPlayerIndex: 1,
      }),
    ],
    [
      'player with all 4 pawns finished missing from rankings',
      () => {
        const base = createMatch({ seed: 1, players: makePlayers(3) });
        return {
          ...base,
          pawns: base.pawns.map((pawn) =>
            pawn.playerId === 'p1' ? { ...pawn, progress: FINISH_PROGRESS } : pawn
          ),
          currentPlayerIndex: 1,
        };
      },
    ],
    [
      'finished match with unfinished non-final ranked player',
      (s) => ({ ...s, phase: 'finished', rankings: ['p1', 'p2'] }),
    ],
    [
      'finished match where auto-ranked last player also finished all pawns',
      () => {
        const finished = makeFinishedState();
        return {
          ...finished,
          pawns: finished.pawns.map((pawn) => ({ ...pawn, progress: FINISH_PROGRESS })),
        };
      },
    ],
    [
      'awaiting_prompt with pendingTurn.nextPhase finished and incomplete rankings',
      () => {
        const paused = makePausedState(2);
        return {
          ...paused,
          pendingTurn: {
            ...paused.pendingTurn!,
            nextPhase: 'finished' as const,
            bonusRollReason: null,
          },
        };
      },
    ],
    [
      'awaiting_prompt with pendingTurn.nextPhase finished and bonusRollReason',
      () => {
        const paused = makeFinishedState(promptVariant);
        return {
          ...paused,
          pendingTurn: {
            ...paused.pendingTurn!,
            bonusRollReason: 'capture' as const,
          },
        };
      },
    ],
    [
      'awaiting_prompt with bonusRollReason pointing to another player',
      () => {
        const paused = makePausedState(2);
        return {
          ...paused,
          pendingTurn: {
            ...paused.pendingTurn!,
            nextPlayerIndex: 1,
            bonusRollReason: 'rolled_six' as const,
          },
        };
      },
    ],
    [
      'awaiting_prompt with pendingTurn resuming a ranked player',
      () => {
        const base = createMatch({ seed: 1, players: makePlayers(3) });
        const withFinishedP1: MatchState = {
          ...base,
          pawns: base.pawns.map((pawn) =>
            pawn.playerId === 'p1' ? { ...pawn, progress: FINISH_PROGRESS } : pawn
          ),
          rankings: ['p1'],
          currentPlayerIndex: 1,
        };
        const rolled = rollExact(withFinishedP1, 6);
        const moved = applyMove(rolled, 'green-0', promptVariant);
        if (!moved.ok) {
          throw new Error(`Expected paused move, got ${moved.error}`);
        }
        return {
          ...moved.state,
          pendingTurn: {
            ...moved.state.pendingTurn!,
            nextPlayerIndex: 0,
            bonusRollReason: null,
          },
        };
      },
    ],
  ])('rejects invalid snapshot: %s', (_label, mutate) => {
    const base = createMatch({ seed: 1, players: makePlayers(2) });
    expect(isMatchState(mutate(base))).toBe(false);
  });
});
