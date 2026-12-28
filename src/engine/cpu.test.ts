import {
  FINISH_PROGRESS,
  YARD_PROGRESS,
  applyMove,
  chooseCpuMove,
  createMatch,
  getLegalMoves,
  rollDice,
  type MatchState,
  type PawnState,
} from './index';

function makeBaseMatch(): MatchState {
  return createMatch({
    seed: 42,
    players: [
      { id: 'p1', name: 'Red CPU', color: 'red', kind: 'cpu' },
      { id: 'p2', name: 'Yellow Human', color: 'yellow', kind: 'human' },
    ],
  });
}

function withPawns(
  state: MatchState,
  progressById: Readonly<Record<string, number>>,
  lastRoll: number | null,
  phase: MatchState['phase'] = 'awaiting_move'
): MatchState {
  const pawns: PawnState[] = state.pawns.map((pawn) =>
    pawn.id in progressById ? { ...pawn, progress: progressById[pawn.id] } : pawn
  );
  return {
    ...state,
    phase,
    lastRoll,
    pawns,
  };
}

describe('chooseCpuMove', () => {
  it('returns null outside awaiting_move phase', () => {
    const base = makeBaseMatch();
    expect(chooseCpuMove(base)).toBeNull();
    expect(
      chooseCpuMove({
        ...base,
        phase: 'finished',
        rankings: ['p1', 'p2'],
      })
    ).toBeNull();
    expect(
      chooseCpuMove({
        ...base,
        phase: 'awaiting_prompt',
        pendingPrompt: {
          id: 'prompt-1',
          type: 'test',
          actorPlayerId: 'p1',
          targetPlayerId: 'p2',
          payload: {},
        },
        pendingTurn: {
          nextPlayerIndex: 0,
          nextPhase: 'awaiting_roll',
          consecutiveSixes: 0,
          bonusRollReason: null,
        },
      })
    ).toBeNull();
  });

  it('returns the sole legal move via fast path', () => {
    const state = withPawns(
      makeBaseMatch(),
      { 'red-0': 10, 'red-1': YARD_PROGRESS, 'red-2': YARD_PROGRESS, 'red-3': YARD_PROGRESS },
      3
    );
    expect(chooseCpuMove(state)).toBe('red-0');
  });

  it('prefers finishing a pawn over capturing an opponent', () => {
    // red-0 at 52 with roll 4 -> finishes (56); red-1 at 1 with roll 4 -> tile 5 captures yellow-0 (outer 5 = yellow progress 31)
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 52,
        'red-1': 1,
        'yellow-0': 31, // (26 + 31) % 52 = 5
      },
      4
    );
    expect(chooseCpuMove(state)).toBe('red-0');
  });

  it('prefers capturing an opponent over entering the home column', () => {
    // red-0 at 49 with roll 3 -> enters home column (52)
    // red-1 at 1 with roll 3 -> tile 4 captures yellow-0 (outer 4 = yellow progress 30)
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 49,
        'red-1': 1,
        'yellow-0': 30, // (26 + 30) % 52 = 4
      },
      3
    );
    expect(chooseCpuMove(state)).toBe('red-1');
  });

  it('prefers capturing the opponent pawn with higher progress', () => {
    // red-0 at 1 + 4 = outer 5 (yellow-0 at progress 31 -> outer 5)
    // red-1 at 20 + 4 = outer 24 (yellow-1 at progress 50 -> outer 24)
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 1,
        'red-1': 20,
        'yellow-0': 31,
        'yellow-1': 50,
      },
      4
    );
    expect(chooseCpuMove(state)).toBe('red-1');
  });

  it('does not treat landing on a safe tile occupied by an opponent as a capture', () => {
    // outer tile 8 is safe; yellow-0 at progress 34 sits on outer 8
    // red-0 at 5 + 3 = 8 (safe tile with yellow-0, no capture)
    // red-1 at 49 + 3 = 52 (enters home column)
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 5,
        'red-1': 49,
        'yellow-0': 34,
      },
      3
    );
    expect(chooseCpuMove(state)).toBe('red-1');
  });

  it('prefers entering home column over deploying from yard', () => {
    // roll 6: red-0 at 48 -> 54 (enters home column); red-1 in yard -> deploy
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 48,
        'red-1': YARD_PROGRESS,
      },
      6
    );
    expect(chooseCpuMove(state)).toBe('red-0');
  });

  it('prefers deploying from yard over advancing an unthreatened outer pawn', () => {
    // roll 6: red-0 at 2 -> 8; red-1 in yard -> deploy
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 2,
        'red-1': YARD_PROGRESS,
        'yellow-0': YARD_PROGRESS,
      },
      6
    );
    expect(chooseCpuMove(state)).toBe('red-1');
  });

  it('escapes a threatened outer tile onto a safe tile over advancing an unthreatened pawn', () => {
    // yellow-0 sits at outer tile 4 (progress 30) threatening red-0 at outer tile 6 (2 tiles ahead)
    // roll 2 moves red-0 from 6 -> 8 (safe star tile, escapes threat)
    // red-1 at 15 -> 17 (unthreatened advance)
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 6,
        'red-1': 15,
        'yellow-0': 30, // (26 + 30) % 52 = 4
      },
      2
    );
    expect(chooseCpuMove(state)).toBe('red-0');
  });

  it('avoids leaving a safe tile into immediate capture range when a safer move exists', () => {
    // yellow-0 sits at outer tile 10 (progress 36), threatening tiles 11..16
    // red-0 sits on safe tile 8; rolling 4 lands on 12 (danger!)
    // red-1 sits at outer tile 20; rolling 4 lands on 24 (no threat)
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 8,
        'red-1': 20,
        'yellow-0': 36, // (26 + 36) % 52 = 10
      },
      4
    );
    expect(chooseCpuMove(state)).toBe('red-1');
  });

  it('does not treat opponents entering their home column as outer-track threats', () => {
    // yellow-0 is at progress 50 (outer tile 24) and will enter its home column on any roll,
    // so it cannot capture red-1 at outer tile 27.
    // roll 5: red-0 moves 35 -> 40 (lead progress); red-1 moves 27 -> 32 (distance 8 from tile 24).
    const state = withPawns(
      makeBaseMatch(),
      {
        'red-0': 35,
        'red-1': 27,
        'yellow-0': 50,
      },
      5
    );
    expect(chooseCpuMove(state)).toBe('red-0');
  });

  it('breaks ties deterministically across repeated calls and pawn IDs', () => {
    // All four pawns in yard on a roll of 6 -> deterministic lexicographically smallest pawnId ('red-0')
    const state = withPawns(makeBaseMatch(), {}, 6);
    const first = chooseCpuMove(state);
    const second = chooseCpuMove(state);
    expect(first).toBe('red-0');
    expect(second).toBe(first);
  });

  it('always returns a legal pawnId across a full simulated 4-player CPU match', () => {
    let state = createMatch({
      seed: 987654321,
      players: [
        { id: 'p1', name: 'R', color: 'red', kind: 'cpu' },
        { id: 'p2', name: 'G', color: 'green', kind: 'cpu' },
        { id: 'p3', name: 'Y', color: 'yellow', kind: 'cpu' },
        { id: 'p4', name: 'B', color: 'blue', kind: 'cpu' },
      ],
    });

    let steps = 0;
    while (state.phase !== 'finished' && steps < 2500) {
      if (state.phase === 'awaiting_roll') {
        const rolled = rollDice(state);
        expect(rolled.ok).toBe(true);
        if (!rolled.ok) break;
        state = rolled.state;
      } else if (state.phase === 'awaiting_move') {
        const legalIds = new Set(getLegalMoves(state).map((m) => m.pawnId));
        const chosen = chooseCpuMove(state);
        expect(chosen).not.toBeNull();
        expect(legalIds.has(chosen as string)).toBe(true);
        const moved = applyMove(state, chosen as string);
        expect(moved.ok).toBe(true);
        if (!moved.ok) break;
        state = moved.state;
      }
      steps += 1;
    }

    expect(state.phase).toBe('finished');
    expect(state.rankings).toHaveLength(4);
    expect(
      state.pawns.filter((p) => p.progress === FINISH_PROGRESS).length
    ).toBeGreaterThanOrEqual(12);
  });
});
