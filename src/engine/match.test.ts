import { createMatch, isMatchState, rollDice } from './match';

describe('match engine skeleton', () => {
  it('initializes deterministic match state with zero turns and no roll', () => {
    const state = createMatch(42);

    expect(state.seed).toBe(42);
    expect(state.rngState).toBe(42);
    expect(state.turnCount).toBe(0);
    expect(state.lastRoll).toBeNull();
  });

  it('produces identical die sequences for the same seed and stays within 1..6', () => {
    let first = createMatch(1337);
    let second = createMatch(1337);
    const firstRolls: number[] = [];
    const secondRolls: number[] = [];

    for (let i = 0; i < 30; i += 1) {
      first = rollDice(first);
      second = rollDice(second);
      expect(first.lastRoll).not.toBeNull();
      expect(first.lastRoll).toBeGreaterThanOrEqual(1);
      expect(first.lastRoll).toBeLessThanOrEqual(6);
      firstRolls.push(first.lastRoll as number);
      secondRolls.push(second.lastRoll as number);
    }

    expect(firstRolls).toEqual(secondRolls);
    expect(new Set(firstRolls).size).toBeGreaterThan(1);
    expect(first.turnCount).toBe(30);
  });

  it('does not mutate the input state when rolling', () => {
    const initial = createMatch(7);
    const next = rollDice(initial);

    expect(initial.turnCount).toBe(0);
    expect(initial.lastRoll).toBeNull();
    expect(initial.rngState).toBe(7);
    expect(next.turnCount).toBe(1);
    expect(next.lastRoll).toBeGreaterThanOrEqual(1);
  });

  it('validates match state shape accurately', () => {
    expect(isMatchState(createMatch(1))).toBe(true);
    expect(isMatchState({ ...createMatch(1), lastRoll: 6, turnCount: 1 })).toBe(true);
    expect(isMatchState({ ...createMatch(1), lastRoll: 7 })).toBe(false);
    expect(isMatchState({ ...createMatch(1), lastRoll: 0 })).toBe(false);
    expect(isMatchState({ ...createMatch(1), turnCount: -1 })).toBe(false);
    expect(isMatchState({ ...createMatch(1), seed: 0x100000000 })).toBe(false);
    expect(isMatchState({ ...createMatch(1), rngState: 0x100000000 })).toBe(false);
    expect(isMatchState({ ...createMatch(1), seed: 'bad' })).toBe(false);
    expect(isMatchState(null)).toBe(false);
    expect(isMatchState('not-an-object')).toBe(false);
  });
});
