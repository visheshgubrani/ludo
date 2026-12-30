import { FINISH_PROGRESS, YARD_PROGRESS, getDefaultSeatColors } from './board';
import { applyMove, createMatch, getForcedMovePawnId, rollDice } from './game';
import type { MatchState, PlayerConfig } from './types';
import { isMatchState } from './validate';

function makePlayers(count: 2 | 3 | 4 = 2): PlayerConfig[] {
  return getDefaultSeatColors(count).map((color, index) => ({
    id: `p${index + 1}`,
    name: `Player ${index + 1}`,
    color,
    kind: index === 0 ? 'human' : 'cpu',
  }));
}

function withAllInYard(state: MatchState, playerId: string): MatchState {
  return {
    ...state,
    pawns: state.pawns.map((pawn) =>
      pawn.playerId === playerId ? { ...pawn, progress: YARD_PROGRESS } : pawn
    ),
  };
}

function withPawnProgress(state: MatchState, pawnId: string, progress: number): MatchState {
  return {
    ...state,
    pawns: state.pawns.map((pawn) => (pawn.id === pawnId ? { ...pawn, progress } : pawn)),
  };
}

function withDrought(state: MatchState, playerId: string, drought: number): MatchState {
  return {
    ...state,
    droughtByPlayer: {
      ...(state.droughtByPlayer ?? {}),
      [playerId]: drought,
    },
  };
}

describe('balanced pacing mode', () => {
  it('deploys pawn 0 and leaves pawns 1..3 in yard for balanced, keeps all in yard for classic', () => {
    const players = makePlayers(4);
    const balanced = createMatch({ seed: 100, players, pacingMode: 'balanced' });
    const classicDefault = createMatch({ seed: 100, players });
    const classicExplicit = createMatch({ seed: 100, players, pacingMode: 'classic' });

    expect(balanced.pacingMode).toBe('balanced');
    expect(classicDefault.pacingMode).toBe('classic');
    expect(classicExplicit.pacingMode).toBe('classic');

    for (const player of players) {
      const owned = balanced.pawns.filter((p) => p.playerId === player.id);
      expect(owned[0].progress).toBe(0);
      expect(owned.slice(1).every((p) => p.progress === YARD_PROGRESS)).toBe(true);
      expect(balanced.droughtByPlayer?.[player.id]).toBe(0);
      expect(balanced.statsByPlayer?.[player.id]).toEqual({
        rolls: 0,
        sixes: 0,
        captures: 0,
        timesCaptured: 0,
        pawnsFinished: 0,
      });
    }

    for (const player of players) {
      const owned = classicDefault.pawns.filter((p) => p.playerId === player.id);
      expect(owned.every((p) => p.progress === YARD_PROGRESS)).toBe(true);
    }

    expect(() =>
      createMatch({
        seed: 1,
        players: makePlayers(2),
        pacingMode: 'turbo' as 'balanced',
      })
    ).toThrow(RangeError);
  });

  it('guarantees a 6 on yard-locked turns at drought >= 3 and resets drought after legal roll', () => {
    const base = withAllInYard(
      createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' }),
      'p1'
    );

    for (let i = 1; i <= 50; i += 1) {
      const seed = Math.imul(i, 2654435761) >>> 0;
      const state = { ...withDrought(base, 'p1', 3), rngState: seed };
      const rolled = rollDice(state);
      expect(rolled.ok).toBe(true);
      if (!rolled.ok) continue;
      expect(rolled.state.lastRoll).toBe(6);
      expect(rolled.state.phase).toBe('awaiting_move');
      expect(rolled.state.droughtByPlayer?.p1).toBe(0);
    }
  });

  it('raises yard-locked P(6) smoothly at drought 0, 1, and 2 in balanced mode', () => {
    const base = withAllInYard(
      createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' }),
      'p1'
    );
    const samples = 1200;
    const rate = (drought: number) => {
      let sixes = 0;
      for (let i = 1; i <= samples; i += 1) {
        const seed = Math.imul(i, 2246822519) >>> 0;
        const rolled = rollDice({ ...withDrought(base, 'p1', drought), rngState: seed });
        if (rolled.ok && rolled.state.lastRoll === 6) sixes += 1;
      }
      return sixes / samples;
    };

    const r0 = rate(0);
    const r1 = rate(1);
    const r2 = rate(2);
    expect(r0).toBeGreaterThan(0.12);
    expect(r0).toBeLessThan(0.22);
    expect(r1).toBeGreaterThan(0.2);
    expect(r1).toBeLessThan(0.31);
    expect(r2).toBeGreaterThan(0.44);
    expect(r2).toBeLessThan(0.56);
  });

  it('keeps classic RNG uniform even at high drought', () => {
    const base = withAllInYard(
      createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'classic' }),
      'p1'
    );
    let nonSix = 0;
    for (let i = 1; i <= 50; i += 1) {
      const seed = Math.imul(i, 2654435761) >>> 0;
      const rolled = rollDice({ ...withDrought(base, 'p1', 5), rngState: seed });
      if (rolled.ok && rolled.state.lastRoll !== 6) nonSix += 1;
    }
    expect(nonSix).toBeGreaterThan(25);
  });

  it('rescues exact-finish stalls at drought >= 3 without affecting normal turns', () => {
    let stall = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });
    stall = {
      ...stall,
      pawns: stall.pawns.map((pawn) =>
        pawn.playerId === 'p1'
          ? { ...pawn, progress: pawn.id === 'red-0' ? 55 : FINISH_PROGRESS }
          : pawn
      ),
    };

    for (let i = 1; i <= 40; i += 1) {
      const seed = Math.imul(i, 1597334677) >>> 0;
      const rolled = rollDice({ ...withDrought(stall, 'p1', 3), rngState: seed });
      expect(rolled.ok).toBe(true);
      if (!rolled.ok) continue;
      expect(rolled.state.lastRoll).toBe(1);
      expect(rolled.state.phase).toBe('awaiting_move');
      expect(rolled.state.droughtByPlayer?.p1).toBe(0);
    }

    // Normal turn (balanced vs classic) matches raw LCG face identically.
    const normalBalanced = createMatch({ seed: 77, players: makePlayers(2), pacingMode: 'balanced' });
    const normalClassic = withPawnProgress(
      createMatch({ seed: 77, players: makePlayers(2), pacingMode: 'classic' }),
      'red-0',
      0
    );
    const rb = rollDice(normalBalanced);
    const rc = rollDice(normalClassic);
    expect(rb.ok && rc.ok && rb.state.lastRoll === rc.state.lastRoll).toBe(true);
  });

  it('tracks rolls, sixes, captures, timesCaptured, and pawnsFinished in statsByPlayer', () => {
    let state = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });
    // Put red-0 at progress 25 and yellow-0 at progress 1 (non-safe outer tile 27); rolling 2 captures.
    state = withPawnProgress(state, 'red-0', 25);
    state = withPawnProgress(state, 'yellow-0', 1);

    let ready: MatchState | null = null;
    for (let i = 1; i <= 200; i += 1) {
      const seed = Math.imul(i, 2654435761) >>> 0;
      const probe = rollDice({ ...state, rngState: seed });
      if (probe.ok && probe.state.lastRoll === 2) {
        ready = { ...state, rngState: seed };
        break;
      }
    }
    expect(ready).not.toBeNull();
    const rolled = rollDice(ready!);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) return;
    expect(rolled.state.statsByPlayer?.p1.rolls).toBe(1);
    expect(rolled.state.statsByPlayer?.p1.sixes).toBe(0);

    const captured = applyMove(rolled.state, 'red-0');
    expect(captured.ok).toBe(true);
    if (!captured.ok) return;
    expect(captured.state.statsByPlayer?.p1.captures).toBe(1);
    expect(captured.state.statsByPlayer?.p2.timesCaptured).toBe(1);

    // Finish a pawn.
    const almostHome = {
      ...captured.state,
      phase: 'awaiting_move' as const,
      lastRoll: 1,
      pawns: captured.state.pawns.map((p) => (p.id === 'red-0' ? { ...p, progress: 55 } : p)),
    };
    const finished = applyMove(almostHome, 'red-0');
    expect(finished.ok).toBe(true);
    if (!finished.ok) return;
    expect(finished.state.statsByPlayer?.p1.pawnsFinished).toBe(1);
  });
});

describe('getForcedMovePawnId', () => {
  it('returns null outside awaiting_move', () => {
    const state = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });
    expect(getForcedMovePawnId(state)).toBeNull();
  });

  it('returns the sole pawn when only one legal move exists', () => {
    const state = {
      ...createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' }),
      phase: 'awaiting_move' as const,
      lastRoll: 3,
    };
    expect(getForcedMovePawnId(state)).toBe('red-0');
  });

  it('returns the first pawn when all legal moves deploy from yard', () => {
    const state = {
      ...createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'classic' }),
      phase: 'awaiting_move' as const,
      lastRoll: 6,
    };
    expect(getForcedMovePawnId(state)).toBe('red-0');
  });

  it('returns the first pawn when all legal moves share the same progress', () => {
    let state = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });
    state = withPawnProgress(state, 'red-0', 5);
    state = withPawnProgress(state, 'red-1', 5);
    const ready = { ...state, phase: 'awaiting_move' as const, lastRoll: 3 };
    expect(getForcedMovePawnId(ready)).toBe('red-0');
  });

  it('returns null when a player has two genuinely distinct moves', () => {
    let state = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });
    state = withPawnProgress(state, 'red-1', 4);
    const ready = { ...state, phase: 'awaiting_move' as const, lastRoll: 3 };
    expect(getForcedMovePawnId(ready)).toBeNull();
  });
});

describe('isMatchState pacing fields', () => {
  it('accepts legacy v1 snapshots omitting pacingMode, droughtByPlayer, and statsByPlayer', () => {
    const {
      pacingMode: _pacingMode,
      droughtByPlayer: _drought,
      statsByPlayer: _stats,
      ...legacy
    } = createMatch({ seed: 1, players: makePlayers(2) });
    expect(isMatchState(legacy)).toBe(true);
  });

  it('accepts valid balanced snapshots and rejects malformed pacing, drought, or stats', () => {
    const valid = createMatch({ seed: 1, players: makePlayers(2), pacingMode: 'balanced' });
    expect(isMatchState(valid)).toBe(true);
    expect(isMatchState({ ...valid, pacingMode: 'fast' })).toBe(false);
    expect(isMatchState({ ...valid, droughtByPlayer: { p1: -1, p2: 0 } })).toBe(false);
    expect(isMatchState({ ...valid, statsByPlayer: { p1: { rolls: -1, sixes: 0, captures: 0, timesCaptured: 0, pawnsFinished: 0 }, p2: valid.statsByPlayer!.p2 } })).toBe(false);
  });
});
