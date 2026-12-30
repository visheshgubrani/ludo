import type { CreateRoomResponse, RoomSnapshot } from '@/protocol';

import {
  ROOM_API_TIMEOUT_MS,
  createOnlineRoom,
  joinOnlineRoom,
  resolveRoomServerUrl,
  toRoomWebSocketUrl,
} from './room-api';

function makeRoomSnapshot(code = 'ABCD23'): RoomSnapshot {
  return {
    code,
    status: 'lobby',
    maxPlayers: 2,
    variantId: 'classic',
    pacingMode: 'classic',
    hostPlayerId: 'p1',
    seq: 1,
    promptDeadlineMs: null,
    seats: [
      {
        playerId: 'p1',
        name: 'Alice',
        color: 'red',
        isHost: true,
        ready: true,
        connected: false,
        botTakeover: false,
        graceDeadlineMs: null,
      },
    ],
  };
}

function makeSessionResponse(code = 'ABCD23'): CreateRoomResponse {
  return {
    code,
    playerId: 'p1',
    sessionToken: 'super-secret-token-xyz',
    room: makeRoomSnapshot(code),
  };
}

describe('resolveRoomServerUrl and toRoomWebSocketUrl', () => {
  it('uses explicit env URL and strips trailing slashes', () => {
    expect(resolveRoomServerUrl({ envUrl: 'https://rooms.example.com///', isDev: false })).toEqual({
      ok: true,
      url: 'https://rooms.example.com',
    });
  });

  it('falls back to platform localhost URLs in dev when env URL is unset', () => {
    expect(resolveRoomServerUrl({ envUrl: '', isDev: true, platformOs: 'android' })).toEqual({
      ok: true,
      url: 'http://10.0.2.2:8787',
    });
    expect(resolveRoomServerUrl({ envUrl: undefined, isDev: true, platformOs: 'ios' })).toEqual({
      ok: true,
      url: 'http://localhost:8787',
    });
  });

  it('returns an explicit error when unset in non-dev or malformed', () => {
    expect(resolveRoomServerUrl({ envUrl: undefined, isDev: false }).ok).toBe(false);
    expect(resolveRoomServerUrl({ envUrl: 'ftp://rooms.example.com', isDev: true }).ok).toBe(false);
    expect(resolveRoomServerUrl({ envUrl: 'not-a-url', isDev: true }).ok).toBe(false);
  });

  it('converts HTTP URLs to WebSocket URLs without embedding tokens', () => {
    expect(toRoomWebSocketUrl('http://localhost:8787', 'ABCD23')).toBe(
      'ws://localhost:8787/rooms/ABCD23/ws'
    );
    expect(toRoomWebSocketUrl('https://rooms.example.com', 'EFGH45')).toBe(
      'wss://rooms.example.com/rooms/EFGH45/ws'
    );
  });
});

describe('createOnlineRoom and joinOnlineRoom', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('creates a room and validates the session response', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      json: async () => makeSessionResponse('ABCD23'),
    });

    const result = await createOnlineRoom(
      { nickname: '  Alice  ', maxPlayers: 2 },
      { serverUrl: 'http://localhost:8787', fetchImpl: mockFetch }
    );

    expect(result).toEqual({ ok: true, value: makeSessionResponse('ABCD23') });
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:8787/rooms',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ nickname: 'Alice', maxPlayers: 2, variantId: 'classic' }),
      })
    );
  });

  it('joins a room with normalized room code and validates inputs locally', async () => {
    const mockFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => makeSessionResponse('ABCD23'),
    });

    const invalid = await joinOnlineRoom(
      { code: 'bad', nickname: 'Bob' },
      { serverUrl: 'http://localhost:8787', fetchImpl: mockFetch }
    );
    expect(invalid.ok).toBe(false);
    expect(mockFetch).not.toHaveBeenCalled();

    const joined = await joinOnlineRoom(
      { code: 'ab-cd 23', nickname: 'Bob' },
      { serverUrl: 'http://localhost:8787', fetchImpl: mockFetch }
    );
    expect(joined.ok).toBe(true);
    expect(mockFetch).toHaveBeenCalledWith(
      'http://localhost:8787/rooms/ABCD23/join',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('maps API errors, rejects invalid success bodies, and never leaks session tokens', async () => {
    const fullFetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: async () => ({ error: 'ROOM_FULL', message: 'Room is full.' }),
    });
    const fullResult = await joinOnlineRoom(
      { code: 'ABCD23', nickname: 'Bob' },
      { serverUrl: 'http://localhost:8787', fetchImpl: fullFetch }
    );
    expect(fullResult).toEqual({
      ok: false,
      code: 'ROOM_FULL',
      message: 'This room is already full.',
    });

    const badBodyFetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ code: 'ABCD23', sessionToken: 'secret-should-not-leak' }),
    });
    const badResult = await createOnlineRoom(
      { nickname: 'Alice', maxPlayers: 2 },
      { serverUrl: 'http://localhost:8787', fetchImpl: badBodyFetch }
    );
    expect(badResult.ok).toBe(false);
    if (!badResult.ok) {
      expect(badResult.message).not.toContain('secret-should-not-leak');
    }
  });

  it('aborts and returns a timeout error after 10 seconds', async () => {
    jest.useFakeTimers();
    const abortableFetch = jest.fn((_url: URL | RequestInfo, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      });
    });

    const promise = createOnlineRoom(
      { nickname: 'Alice', maxPlayers: 2 },
      { serverUrl: 'http://localhost:8787', fetchImpl: abortableFetch }
    );
    await jest.advanceTimersByTimeAsync(ROOM_API_TIMEOUT_MS);
    const result = await promise;
    expect(result).toEqual({
      ok: false,
      code: 'TIMEOUT',
      message: 'Room server took too long to respond. Please try again.',
    });
  });
});
