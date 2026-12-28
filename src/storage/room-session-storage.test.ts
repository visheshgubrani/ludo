import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  ROOM_SESSION_STORAGE_KEY,
  clearRoomSession,
  loadRoomSession,
  saveRoomSession,
  type StoredRoomSession,
} from './room-session-storage';

const validSession: StoredRoomSession = {
  version: 1,
  code: 'ABCD23',
  playerId: 'p1',
  sessionToken: 'secret-token-value',
  nickname: 'Alice',
};

describe('room-session-storage', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.restoreAllMocks();
  });

  it('round-trips a valid session under the expected storage key', async () => {
    await saveRoomSession(validSession);
    expect(await AsyncStorage.getItem(ROOM_SESSION_STORAGE_KEY)).not.toBeNull();
    expect(await loadRoomSession()).toEqual(validSession);

    await clearRoomSession();
    expect(await loadRoomSession()).toBeNull();
  });

  it('returns null for missing, malformed, invalid, or failing reads', async () => {
    expect(await loadRoomSession()).toBeNull();

    await AsyncStorage.setItem(ROOM_SESSION_STORAGE_KEY, '{bad-json');
    expect(await loadRoomSession()).toBeNull();

    await AsyncStorage.setItem(
      ROOM_SESSION_STORAGE_KEY,
      JSON.stringify({ ...validSession, version: 2 })
    );
    expect(await loadRoomSession()).toBeNull();

    await AsyncStorage.setItem(
      ROOM_SESSION_STORAGE_KEY,
      JSON.stringify({ ...validSession, code: 'BAD01O' })
    );
    expect(await loadRoomSession()).toBeNull();

    await AsyncStorage.setItem(
      ROOM_SESSION_STORAGE_KEY,
      JSON.stringify({ ...validSession, sessionToken: '' })
    );
    expect(await loadRoomSession()).toBeNull();

    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk error'));
    expect(await loadRoomSession()).toBeNull();
  });

  it('serializes save and clear calls so a slow save cannot overwrite a later clear', async () => {
    let resolveFirstWrite: (() => void) | undefined;
    const originalSetItem = AsyncStorage.setItem.bind(AsyncStorage);
    const setSpy = jest.spyOn(AsyncStorage, 'setItem').mockImplementationOnce(
      (key, value) =>
        new Promise<void>((resolve) => {
          resolveFirstWrite = () => {
            void originalSetItem(key, value).then(resolve);
          };
        })
    );

    const savePromise = saveRoomSession(validSession);
    const clearPromise = clearRoomSession();
    await Promise.resolve();
    resolveFirstWrite?.();
    await Promise.all([savePromise, clearPromise]);

    expect(await loadRoomSession()).toBeNull();
    setSpy.mockRestore();
  });
});
