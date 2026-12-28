export interface MatchState {
  readonly seed: number;
  readonly rngState: number;
  readonly turnCount: number;
  readonly lastRoll: number | null;
}

const UINT32_MOD = 0x100000000;

export function createMatch(seed: number): MatchState {
  const normalizedSeed = seed >>> 0;
  return {
    seed: normalizedSeed,
    rngState: normalizedSeed,
    turnCount: 0,
    lastRoll: null,
  };
}

/** Deterministic PRNG step (Numerical Recipes LCG) so rolls reproduce identically across devices and server. */
function nextRng(state: number): { value: number; nextState: number } {
  const nextState = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  return {
    value: nextState / UINT32_MOD,
    nextState,
  };
}

export function rollDice(state: MatchState): MatchState {
  const { value, nextState } = nextRng(state.rngState);
  const die = Math.floor(value * 6) + 1;
  return {
    seed: state.seed,
    rngState: nextState,
    turnCount: state.turnCount + 1,
    lastRoll: die,
  };
}

export function isMatchState(value: unknown): value is MatchState {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  const validSeed =
    Number.isInteger(candidate.seed) &&
    (candidate.seed as number) >= 0 &&
    (candidate.seed as number) < UINT32_MOD;
  const validRng =
    Number.isInteger(candidate.rngState) &&
    (candidate.rngState as number) >= 0 &&
    (candidate.rngState as number) < UINT32_MOD;
  const validTurn = Number.isInteger(candidate.turnCount) && (candidate.turnCount as number) >= 0;
  const validRoll =
    candidate.lastRoll === null ||
    (Number.isInteger(candidate.lastRoll) &&
      (candidate.lastRoll as number) >= 1 &&
      (candidate.lastRoll as number) <= 6);

  return validSeed && validRng && validTurn && validRoll;
}
