import AsyncStorage from '@react-native-async-storage/async-storage';

import { createMatch, rollDice } from '@/engine/match';

import {
  MATCH_STORAGE_KEY,
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from './match-storage';

describe('match storage', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('returns null when storage is empty', async () => {
    await expect(loadMatchSnapshot()).resolves.toBeNull();
  });

  it('saves and loads a match snapshot round-trip', async () => {
    const rolled = rollDice(createMatch(99));
    await saveMatchSnapshot(rolled);

    const loaded = await loadMatchSnapshot();
    expect(loaded).toEqual(rolled);
  });

  it('clears a stored snapshot', async () => {
    await saveMatchSnapshot(rollDice(createMatch(5)));
    await clearMatchSnapshot();

    await expect(loadMatchSnapshot()).resolves.toBeNull();
  });

  it.each([
    ['corrupted json', '{broken-json'],
    ['primitive value', '42'],
    ['missing fields', JSON.stringify({ seed: 1 })],
    ['out-of-range roll', JSON.stringify({ seed: 1, rngState: 2, turnCount: 1, lastRoll: 99 })],
    ['negative turnCount', JSON.stringify({ seed: 1, rngState: 2, turnCount: -3, lastRoll: 2 })],
  ])('returns null without throwing for %s', async (_label, raw) => {
    await AsyncStorage.setItem(MATCH_STORAGE_KEY, raw);

    await expect(loadMatchSnapshot()).resolves.toBeNull();
  });
});
