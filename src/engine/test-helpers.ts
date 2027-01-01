import { rollDice } from './game';
import type { MatchState } from './types';

export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function withNextRoll(state: MatchState, targetDie: number): MatchState {
  for (let i = 0; i < 500; i += 1) {
    // Spread candidates across the uint32 range so the LCG hits every die face quickly.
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

export function rollExact(state: MatchState, die: number): MatchState {
  const rolled = rollDice(withNextRoll(state, die));
  if (!rolled.ok) {
    throw new Error(`Expected roll to succeed, got ${rolled.error}`);
  }
  return rolled.state;
}
