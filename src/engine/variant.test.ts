import { applyMove, createMatch, resolvePrompt, rollDice } from './game';
import type { GameEvent, MatchState, PendingPrompt, VariantRules } from './types';
import { classicVariant } from './variant';

function createBaseMatch(): MatchState {
  return createMatch({
    seed: 7,
    players: [
      { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
    ],
  });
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

const capturePromptVariant: VariantRules = {
  id: 'fake-capture-prompt',
  afterMove(_state, events) {
    const capture = events.find(
      (event): event is Extract<GameEvent, { type: 'pawn_captured' }> =>
        event.type === 'pawn_captured'
    );
    if (!capture) {
      return null;
    }
    return {
      id: `prompt-${capture.capturedPawnId}`,
      type: 'capture_challenge',
      actorPlayerId: capture.capturedPlayerId,
      targetPlayerId: capture.attackerPlayerId,
      payload: { tile: capture.tile, category: 'truth' },
    };
  },
  onPromptResolved(_state, prompt, resolution) {
    return [
      {
        type: 'prompt_resolved',
        promptId: prompt.id,
        actorPlayerId: resolution.actorPlayerId,
        outcome: `followup:${resolution.outcome}`,
      },
    ];
  },
};

const alwaysPromptVariant: VariantRules = {
  id: 'fake-always-prompt',
  afterMove(state): PendingPrompt {
    const current = state.players[state.currentPlayerIndex];
    return {
      id: `turn-prompt-${state.turnCount}`,
      type: 'turn_check',
      actorPlayerId: current.id,
      targetPlayerId: null,
      payload: { round: state.turnCount },
    };
  },
};

describe('VariantRules and PendingPrompt lifecycle', () => {
  it('never pauses on capture when using classicVariant', () => {
    let state = createBaseMatch();
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'yellow-0', 31); // outer tile 5
    const rolled = rollExact(state, 3);
    const moved = applyMove(rolled, 'red-0', classicVariant);

    expect(classicVariant.id).toBe('classic');
    expect(moved.ok).toBe(true);
    if (!moved.ok) {
      return;
    }
    expect(moved.state.phase).toBe('awaiting_roll');
    expect(moved.state.pendingPrompt).toBeNull();
    expect(moved.state.pendingTurn).toBeNull();
    expect(moved.events.some((event) => event.type === 'prompt_opened')).toBe(false);
    expect(moved.events).toContainEqual({
      type: 'bonus_roll_granted',
      playerId: 'p1',
      reason: 'capture',
    });
  });

  it('pauses on capture, blocks roll/move while paused, validates prompt resolution, and resumes bonus turn after JSON round-trip', () => {
    let state = createBaseMatch();
    state = setPawnProgress(state, 'red-0', 2);
    state = setPawnProgress(state, 'yellow-0', 31); // outer tile 5
    const rolled = rollExact(state, 3);
    const paused = applyMove(rolled, 'red-0', capturePromptVariant);

    expect(paused.ok).toBe(true);
    if (!paused.ok) {
      return;
    }
    expect(paused.state.phase).toBe('awaiting_prompt');
    expect(paused.state.pendingPrompt).toEqual({
      id: 'prompt-yellow-0',
      type: 'capture_challenge',
      actorPlayerId: 'p2',
      targetPlayerId: 'p1',
      payload: { tile: 5, category: 'truth' },
    });
    expect(paused.events.map((event) => event.type)).toEqual([
      'pawn_moved',
      'pawn_captured',
      'prompt_opened',
    ]);

    expect(rollDice(paused.state)).toEqual({
      ok: false,
      error: 'INVALID_PHASE',
      state: paused.state,
    });
    expect(applyMove(paused.state, 'red-0', capturePromptVariant)).toEqual({
      ok: false,
      error: 'INVALID_PHASE',
      state: paused.state,
    });
    expect(
      resolvePrompt(
        paused.state,
        { promptId: 'wrong-id', actorPlayerId: 'p2', outcome: 'completed' },
        capturePromptVariant
      )
    ).toEqual({ ok: false, error: 'PROMPT_ID_MISMATCH', state: paused.state });
    expect(
      resolvePrompt(
        paused.state,
        { promptId: 'prompt-yellow-0', actorPlayerId: 'p1', outcome: 'completed' },
        capturePromptVariant
      )
    ).toEqual({ ok: false, error: 'INVALID_PROMPT_ACTOR', state: paused.state });

    // Round-trip through JSON to verify paused state survives serialization intact.
    const restored: MatchState = JSON.parse(JSON.stringify(paused.state));
    const resumed = resolvePrompt(
      restored,
      { promptId: 'prompt-yellow-0', actorPlayerId: 'p2', outcome: 'completed' },
      capturePromptVariant
    );

    expect(resumed.ok).toBe(true);
    if (!resumed.ok) {
      return;
    }
    expect(resumed.state.phase).toBe('awaiting_roll');
    expect(resumed.state.currentPlayerIndex).toBe(0);
    expect(resumed.state.pendingPrompt).toBeNull();
    expect(resumed.state.pendingTurn).toBeNull();
    expect(resumed.events).toEqual([
      {
        type: 'prompt_resolved',
        promptId: 'prompt-yellow-0',
        actorPlayerId: 'p2',
        outcome: 'completed',
      },
      {
        type: 'prompt_resolved',
        promptId: 'prompt-yellow-0',
        actorPlayerId: 'p2',
        outcome: 'followup:completed',
      },
      { type: 'bonus_roll_granted', playerId: 'p1', reason: 'capture' },
    ]);
  });

  it('resumes turn_changed to the next player when a non-bonus move opens a prompt', () => {
    let state = createBaseMatch();
    state = setPawnProgress(state, 'red-0', 2);
    const rolled = rollExact(state, 3);
    const paused = applyMove(rolled, 'red-0', alwaysPromptVariant);

    expect(paused.ok).toBe(true);
    if (!paused.ok) {
      return;
    }
    expect(paused.state.phase).toBe('awaiting_prompt');

    const resumed = resolvePrompt(
      paused.state,
      { promptId: 'turn-prompt-1', actorPlayerId: 'p1', outcome: 'ok' },
      alwaysPromptVariant
    );

    expect(resumed.ok).toBe(true);
    if (!resumed.ok) {
      return;
    }
    expect(resumed.state.phase).toBe('awaiting_roll');
    expect(resumed.state.currentPlayerIndex).toBe(1);
    expect(resumed.events).toEqual([
      {
        type: 'prompt_resolved',
        promptId: 'turn-prompt-1',
        actorPlayerId: 'p1',
        outcome: 'ok',
      },
      { type: 'turn_changed', previousPlayerId: 'p1', nextPlayerId: 'p2' },
    ]);
  });

  it('rejects resolvePrompt when match is finished, not paused, or missing pending metadata', () => {
    const initial = createBaseMatch();
    expect(
      resolvePrompt(initial, { promptId: 'x', actorPlayerId: 'p1', outcome: 'ok' })
    ).toEqual({ ok: false, error: 'INVALID_PHASE', state: initial });

    const finished: MatchState = { ...initial, phase: 'finished' };
    expect(
      resolvePrompt(finished, { promptId: 'x', actorPlayerId: 'p1', outcome: 'ok' })
    ).toEqual({ ok: false, error: 'MATCH_FINISHED', state: finished });

    const corruptPause: MatchState = { ...initial, phase: 'awaiting_prompt' };
    expect(
      resolvePrompt(corruptPause, { promptId: 'x', actorPlayerId: 'p1', outcome: 'ok' })
    ).toEqual({ ok: false, error: 'NO_PENDING_PROMPT', state: corruptPause });
  });
});
