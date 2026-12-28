import { applyMove, createMatch, resolvePrompt, rollDice } from './game';
import {
  DARE_DECK,
  TRUTH_DECK,
  TRUTH_OR_DARE_OUTCOMES,
  TRUTH_OR_DARE_PLAYER_OUTCOMES,
  TRUTH_OR_DARE_PROMPT_TYPE,
  TRUTH_OR_DARE_VARIANT_ID,
  parseTruthOrDarePayload,
  truthOrDareVariant,
} from './truth-or-dare';
import type { MatchState } from './types';
import { isMatchState } from './validate';
import { SUPPORTED_VARIANTS, classicVariant, getVariantMeta, getVariantRules } from './variant';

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

function setPawnProgress(state: MatchState, pawnId: string, progress: number): MatchState {
  return {
    ...state,
    pawns: state.pawns.map((pawn) => (pawn.id === pawnId ? { ...pawn, progress } : pawn)),
  };
}

function rollExact(state: MatchState, die: number): MatchState {
  const rolled = rollDice(withNextRoll(state, die));
  if (!rolled.ok) {
    throw new Error(`Expected roll to succeed, got ${rolled.error}`);
  }
  return rolled.state;
}

describe('Truth-or-Dare variant and canonical variant registry', () => {
  it('registers classic and truth-or-dare with party-safe decks of at least 20 cards each', () => {
    expect(SUPPORTED_VARIANTS.map((v) => v.id)).toEqual(['classic', TRUTH_OR_DARE_VARIANT_ID]);
    expect(getVariantRules('classic')).toBe(classicVariant);
    expect(getVariantRules(TRUTH_OR_DARE_VARIANT_ID)).toBe(truthOrDareVariant);
    expect(getVariantRules('unknown-variant')).toBeNull();
    expect(getVariantMeta('classic')?.name).toBe('Classic');
    expect(getVariantMeta(TRUTH_OR_DARE_VARIANT_ID)?.name).toBe('Truth or Dare');
    expect(getVariantMeta('missing')).toBeNull();

    expect(TRUTH_DECK.length).toBeGreaterThanOrEqual(20);
    expect(DARE_DECK.length).toBeGreaterThanOrEqual(20);
    expect(new Set(TRUTH_DECK.map((c) => c.id)).size).toBe(TRUTH_DECK.length);
    expect(new Set(DARE_DECK.map((c) => c.id)).size).toBe(DARE_DECK.length);
    for (const card of [...TRUTH_DECK, ...DARE_DECK]) {
      expect(card.text.trim().length).toBeGreaterThan(8);
    }
  });

  it('opens a deterministic truth_or_dare prompt on human capture without mutating rngState', () => {
    let state = createMatch({
      seed: 42,
      variantId: TRUTH_OR_DARE_VARIANT_ID,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'yellow-0', 31); // outer tile 5
    const rolled = rollExact(state, 3);
    const rngBeforeMove = rolled.rngState;

    const first = applyMove(rolled, 'red-0', truthOrDareVariant);
    const second = applyMove(rolled, 'red-0', truthOrDareVariant);

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    if (!first.ok || !second.ok) return;

    expect(first.state.phase).toBe('awaiting_prompt');
    expect(first.state.rngState).toBe(rngBeforeMove);
    expect(isMatchState(first.state)).toBe(true);
    expect(first.state.pendingPrompt?.type).toBe(TRUTH_OR_DARE_PROMPT_TYPE);
    expect(first.state.pendingPrompt?.actorPlayerId).toBe('p2');
    expect(first.state.pendingPrompt?.targetPlayerId).toBe('p1');
    expect(first.state.pendingPrompt).toEqual(second.state.pendingPrompt);

    const payload = parseTruthOrDarePayload(first.state.pendingPrompt!.payload);
    expect(payload).not.toBeNull();
    expect(TRUTH_DECK.some((c) => c.id === payload!.truthId && c.text === payload!.truthText)).toBe(
      true
    );
    expect(DARE_DECK.some((c) => c.id === payload!.dareId && c.text === payload!.dareText)).toBe(
      true
    );
    expect(first.events.map((e) => e.type)).toEqual([
      'pawn_moved',
      'pawn_captured',
      'prompt_opened',
    ]);
  });

  it('skips prompt when only CPU pawns are captured', () => {
    let state = createMatch({
      seed: 11,
      variantId: TRUTH_OR_DARE_VARIANT_ID,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'CPU 2', color: 'yellow', kind: 'cpu' },
      ],
    });
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'yellow-0', 31); // outer tile 5
    const rolled = rollExact(state, 3);
    const moved = applyMove(rolled, 'red-0', truthOrDareVariant);

    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.state.phase).toBe('awaiting_roll');
    expect(moved.state.pendingPrompt).toBeNull();
    expect(moved.events.some((e) => e.type === 'prompt_opened')).toBe(false);
    expect(moved.events).toContainEqual({
      type: 'bonus_roll_granted',
      playerId: 'p1',
      reason: 'capture',
    });
  });

  it('selects the first captured human player in a mixed CPU+human multi-capture', () => {
    let state = createMatch({
      seed: 9,
      variantId: TRUTH_OR_DARE_VARIANT_ID,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'CPU 2', color: 'green', kind: 'cpu' },
        { id: 'p3', name: 'Cara', color: 'yellow', kind: 'human' },
      ],
    });
    // Outer tile 5 for red=5, green=(5-13+52)=44, yellow=(5-26+52)=31.
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'green-0', 44);
    state = setPawnProgress(state, 'yellow-0', 31);
    const rolled = rollExact(state, 3);
    const moved = applyMove(rolled, 'red-0', truthOrDareVariant);

    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.state.phase).toBe('awaiting_prompt');
    expect(moved.state.pendingPrompt?.actorPlayerId).toBe('p3');
    expect(moved.state.pendingPrompt?.targetPlayerId).toBe('p1');
  });

  it('rejects invalid outcomes with INVALID_PROMPT_OUTCOME and resumes bonus roll on valid outcomes after JSON round-trip', () => {
    expect(TRUTH_OR_DARE_PLAYER_OUTCOMES).toEqual(['truth_done', 'dare_done', 'skipped']);
    expect(TRUTH_OR_DARE_OUTCOMES).toEqual([
      'truth_done',
      'dare_done',
      'skipped',
      'timed_out',
      'auto_skipped',
    ]);

    let state = createMatch({
      seed: 7,
      variantId: TRUTH_OR_DARE_VARIANT_ID,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'yellow-0', 31);
    const paused = applyMove(rollExact(state, 3), 'red-0', truthOrDareVariant);
    expect(paused.ok).toBe(true);
    if (!paused.ok) return;

    const restored: MatchState = JSON.parse(JSON.stringify(paused.state));
    const promptId = restored.pendingPrompt!.id;

    const rejected = resolvePrompt(
      restored,
      { promptId, actorPlayerId: 'p2', outcome: 'bogus_outcome' },
      truthOrDareVariant
    );
    expect(rejected).toEqual({
      ok: false,
      error: 'INVALID_PROMPT_OUTCOME',
      state: restored,
    });

    for (const outcome of TRUTH_OR_DARE_OUTCOMES) {
      const resolved = resolvePrompt(
        restored,
        { promptId, actorPlayerId: 'p2', outcome },
        truthOrDareVariant
      );
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) return;
      expect(resolved.state.phase).toBe('awaiting_roll');
      expect(resolved.state.currentPlayerIndex).toBe(0);
      expect(resolved.state.pendingPrompt).toBeNull();
      expect(resolved.events).toEqual([
        { type: 'prompt_resolved', promptId, actorPlayerId: 'p2', outcome },
        { type: 'bonus_roll_granted', playerId: 'p1', reason: 'capture' },
      ]);
    }
  });

  it('never pauses when using classicVariant', () => {
    let state = createMatch({
      seed: 7,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'yellow-0', 31);
    const moved = applyMove(rollExact(state, 3), 'red-0', classicVariant);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.state.phase).toBe('awaiting_roll');
    expect(moved.state.pendingPrompt).toBeNull();
  });
});
