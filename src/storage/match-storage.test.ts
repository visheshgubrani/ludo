import AsyncStorage from '@react-native-async-storage/async-storage';

import { applyMove, createMatch, getLegalMoves, rollDice } from '@/engine';

import {
  MATCH_STORAGE_KEY,
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from './match-storage';

function createSmokeMatch(seed: number) {
  return createMatch({
    seed,
    players: [
      { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Player 2', color: 'yellow', kind: 'cpu' },
    ],
  });
}

describe('match storage', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('returns null when storage is empty', async () => {
    await expect(loadMatchSnapshot()).resolves.toBeNull();
  });

  it('saves and loads a full match snapshot round-trip', async () => {
    let state = createSmokeMatch(99);
    const rolled = rollDice(state);
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) {
      return;
    }
    state = rolled.state;
    const moves = getLegalMoves(state);
    if (moves.length > 0) {
      const moved = applyMove(state, moves[0].pawnId);
      expect(moved.ok).toBe(true);
      if (moved.ok) {
        state = moved.state;
      }
    }

    await saveMatchSnapshot(state);

    const loaded = await loadMatchSnapshot();
    expect(loaded).toEqual(state);
  });

  it('clears a stored snapshot', async () => {
    const rolled = rollDice(createSmokeMatch(5));
    expect(rolled.ok).toBe(true);
    if (!rolled.ok) {
      return;
    }
    await saveMatchSnapshot(rolled.state);
    await clearMatchSnapshot();

    await expect(loadMatchSnapshot()).resolves.toBeNull();
  });

  it('serializes save and clear writes so a slow save cannot overwrite a later clear', async () => {
    const state = createSmokeMatch(77);
    let resolveFirstWrite: (() => void) | undefined;
    const originalSetItem = AsyncStorage.setItem.bind(AsyncStorage);
    const setItemSpy = jest.spyOn(AsyncStorage, 'setItem').mockImplementationOnce(
      (key, value) =>
        new Promise<void>((resolve) => {
          resolveFirstWrite = () => {
            void originalSetItem(key, value).then(resolve);
          };
        })
    );

    const savePromise = saveMatchSnapshot(state);
    const clearPromise = clearMatchSnapshot();

    // Let the microtask queue reach setItem before resolving the slow save.
    await Promise.resolve();
    resolveFirstWrite?.();
    await Promise.all([savePromise, clearPromise]);

    await expect(loadMatchSnapshot()).resolves.toBeNull();
    setItemSpy.mockRestore();
  });

  it.each([
    ['corrupted json', '{broken-json'],
    ['primitive value', '42'],
    ['missing fields', JSON.stringify({ seed: 1 })],
    ['earlier skeleton snapshot', JSON.stringify({ seed: 1, rngState: 2, turnCount: 3, lastRoll: 4 })],
    ['out-of-range roll', JSON.stringify({ ...createSmokeMatch(1), lastRoll: 99 })],
    ['negative turnCount', JSON.stringify({ ...createSmokeMatch(1), turnCount: -3 })],
  ])('returns null without throwing for %s', async (_label, raw) => {
    await AsyncStorage.setItem(MATCH_STORAGE_KEY, raw);

    await expect(loadMatchSnapshot()).resolves.toBeNull();
  });
});
