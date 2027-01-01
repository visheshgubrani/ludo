import {
  FINISH_PROGRESS,
  YARD_PROGRESS,
  getDefaultSeatColors,
} from './board';
import { chooseCpuMove } from './cpu';
import {
  applyMove,
  createMatch,
  getForcedMovePawnId,
  getLegalMoves,
  resolvePrompt,
  rollDice,
} from './game';
import { createSeededRandom } from './test-helpers';
import { truthOrDareVariant } from './truth-or-dare';
import type { GameEvent, MatchState, PlayerConfig } from './types';
import { isMatchState } from './validate';
import { classicVariant } from './variant';

function makePlayers(count: 2 | 3 | 4): PlayerConfig[] {
  return getDefaultSeatColors(count).map((color, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    color,
    kind: index === 0 ? 'human' : 'cpu',
  }));
}

const PROMPT_OUTCOMES = ['truth_done', 'dare_done', 'skipped'] as const;

describe('engine properties from prior bug fixes', () => {
  it('keeps every reachable snapshot valid, serializable, and deterministic across seeded playouts', () => {
    const random = createSeededRandom(0xc0ffee);
    let awaitingMoveSamples = 0;
    let promptSamples = 0;

    for (const count of [2, 3, 4] as const) {
      for (let run = 0; run < 3; run += 1) {
        const seed = Math.floor(random() * 0x100000000) >>> 0;
        const variantId = run === 1 ? 'truth-or-dare' : 'classic';
        const pacingMode = run === 2 ? 'classic' : 'balanced';
        const variant = variantId === 'classic' ? classicVariant : truthOrDareVariant;
        const players = makePlayers(count);
        let state = createMatch({ seed, players, variantId, pacingMode });
        let mirror = createMatch({ seed, players, variantId, pacingMode });

        for (let step = 0; step < 140 && state.phase !== 'finished'; step += 1) {
          expect(isMatchState(state)).toBe(true);
          expect(JSON.parse(JSON.stringify(state))).toEqual(state);
          expect(JSON.stringify(state).length).toBeLessThan(50_000);
          expect(state.pawns).toHaveLength(count * 4);
          for (const pawn of state.pawns) {
            expect(pawn.progress).toBeGreaterThanOrEqual(YARD_PROGRESS);
            expect(pawn.progress).toBeLessThanOrEqual(FINISH_PROGRESS);
          }

          const before = JSON.stringify(state);
          let next: MatchState;
          let mirrorNext: MatchState;
          let events: readonly GameEvent[];
          let mirrorEvents: readonly GameEvent[];

          if (state.phase === 'awaiting_roll') {
            const rolled = rollDice(state);
            const mirrored = rollDice(mirror);
            expect(rolled.ok).toBe(true);
            expect(mirrored).toEqual(rolled);
            if (!rolled.ok) break;
            next = rolled.state;
            mirrorNext = mirrored.ok ? mirrored.state : mirror;
            events = rolled.events;
            mirrorEvents = mirrored.ok ? mirrored.events : [];
          } else if (state.phase === 'awaiting_move') {
            const moves = getLegalMoves(state);
            expect(moves.length).toBeGreaterThan(0);
            awaitingMoveSamples += 1;

            const forced = getForcedMovePawnId(state);
            const sameProgress = moves.every((move) => move.fromProgress === moves[0].fromProgress);
            if (sameProgress) {
              expect(forced).toBe(moves[0].pawnId);
            } else {
              expect(forced).toBeNull();
            }

            const cpuChoice = chooseCpuMove(state);
            expect(moves.some((move) => move.pawnId === cpuChoice)).toBe(true);

            const rejected = applyMove(state, `${seed}-unknown-pawn`, variant);
            expect(rejected.ok).toBe(false);
            if (!rejected.ok) {
              expect(rejected.error).toBe('UNKNOWN_PAWN');
            }
            expect(JSON.stringify(state)).toBe(before);

            const chosen = moves[Math.floor(random() * moves.length)];
            const moved = applyMove(state, chosen.pawnId, variant);
            const mirrored = applyMove(mirror, chosen.pawnId, variant);
            expect(moved.ok).toBe(true);
            expect(mirrored).toEqual(moved);
            if (!moved.ok) break;
            next = moved.state;
            mirrorNext = mirrored.ok ? mirrored.state : mirror;
            events = moved.events;
            mirrorEvents = mirrored.ok ? mirrored.events : [];
          } else {
            if (state.pendingPrompt === null) break;
            promptSamples += 1;
            const outcome = PROMPT_OUTCOMES[Math.floor(random() * PROMPT_OUTCOMES.length)];
            const resolution = {
              promptId: state.pendingPrompt.id,
              actorPlayerId: state.pendingPrompt.actorPlayerId,
              outcome,
            };
            const resolved = resolvePrompt(state, resolution, variant);
            const mirrored = resolvePrompt(mirror, resolution, variant);
            expect(resolved.ok).toBe(true);
            expect(mirrored).toEqual(resolved);
            if (!resolved.ok) break;
            next = resolved.state;
            mirrorNext = mirrored.ok ? mirrored.state : mirror;
            events = resolved.events;
            mirrorEvents = mirrored.ok ? mirrored.events : [];
          }

          expect(JSON.stringify(state)).toBe(before);
          expect(mirrorNext).toEqual(next);
          expect(mirrorEvents).toEqual(events);
          state = next;
          mirror = mirrorNext;
        }

        expect(isMatchState(state)).toBe(true);
        if (state.phase === 'finished') {
          expect(state.rankings).toHaveLength(count);
        }
      }
    }

    expect(awaitingMoveSamples).toBeGreaterThan(0);
    expect(promptSamples).toBeGreaterThan(0);
  });

  it('accepts every uint32 seed/state and rejects every value outside that range', () => {
    const base = createMatch({ seed: 1, players: makePlayers(2) });
    const random = createSeededRandom(0xbad5eed);

    for (let i = 0; i < 100; i += 1) {
      const value = Math.floor(random() * 0x100000000) >>> 0;
      expect(isMatchState({ ...base, seed: value, rngState: value })).toBe(true);
      expect(createMatch({ seed: value, players: makePlayers(2) }).seed).toBe(value);
    }

    for (const value of [-1, 0x100000000, 0x200000000, 1.5, Number.NaN, Infinity]) {
      expect(isMatchState({ ...base, seed: value })).toBe(false);
      expect(isMatchState({ ...base, rngState: value })).toBe(false);
      expect(() => createMatch({ seed: value, players: makePlayers(2) })).toThrow(RangeError);
    }
  });

  it('guarantees a legal balanced-pacing outcome from yard or exact-finish droughts and resets drought', () => {
    const random = createSeededRandom(0x51de);
    const base = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });

    for (let i = 0; i < 60; i += 1) {
      const rngState = Math.floor(random() * 0x100000000) >>> 0;
      const drought = 3 + Math.floor(random() * 4);

      const allInYard: MatchState = {
        ...base,
        rngState,
        droughtByPlayer: { ...base.droughtByPlayer, p1: drought },
        pawns: base.pawns.map((pawn) =>
          pawn.playerId === 'p1' ? { ...pawn, progress: YARD_PROGRESS } : pawn
        ),
      };
      const yardRoll = rollDice(allInYard);
      expect(yardRoll.ok).toBe(true);
      if (yardRoll.ok) {
        expect(yardRoll.state.lastRoll).toBe(6);
        expect(yardRoll.state.phase).toBe('awaiting_move');
        expect(yardRoll.state.droughtByPlayer?.p1).toBe(0);
        expect(getLegalMoves(yardRoll.state).length).toBeGreaterThan(0);
      }

      const exactFinishStall: MatchState = {
        ...base,
        rngState,
        droughtByPlayer: { ...base.droughtByPlayer, p1: drought },
        pawns: base.pawns.map((pawn) =>
          pawn.playerId === 'p1'
            ? { ...pawn, progress: pawn.id === 'red-3' ? FINISH_PROGRESS - 1 : FINISH_PROGRESS }
            : pawn
        ),
      };
      const stallRoll = rollDice(exactFinishStall);
      expect(stallRoll.ok).toBe(true);
      if (stallRoll.ok) {
        expect(stallRoll.state.lastRoll).toBe(1);
        expect(stallRoll.state.phase).toBe('awaiting_move');
        expect(stallRoll.state.droughtByPlayer?.p1).toBe(0);
        expect(getLegalMoves(stallRoll.state).some((move) => move.pawnId === 'red-3')).toBe(true);
      }
    }
  });
});
