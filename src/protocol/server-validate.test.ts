import { createMatch } from '../engine';
import {
  MAX_SERVER_MESSAGE_BYTES,
  PROMPT_TIMEOUT_MS,
  parseApiErrorBody,
  parseRoomSessionResponse,
  parseServerMessage,
  sanitizeMatchForClient,
  type RoomSeat,
  type RoomSnapshot,
} from './index';

function makeSeat(overrides: Partial<RoomSeat> = {}): RoomSeat {
  return {
    playerId: 'p1',
    name: 'Alice',
    color: 'red',
    isHost: true,
    ready: true,
    connected: true,
    botTakeover: false,
    graceDeadlineMs: null,
    ...overrides,
  };
}

function makeRoom(overrides: Partial<RoomSnapshot> = {}): RoomSnapshot {
  return {
    code: 'ABCD23',
    status: 'lobby',
    maxPlayers: 2,
    variantId: 'classic',
    pacingMode: 'classic',
    hostPlayerId: 'p1',
    seats: [makeSeat()],
    seq: 1,
    promptDeadlineMs: null,
    ...overrides,
  };
}

function makeScrubbedMatch() {
  return sanitizeMatchForClient(
    createMatch({
      seed: 42,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    })
  );
}

describe('parseApiErrorBody', () => {
  it('accepts valid API error bodies', () => {
    expect(parseApiErrorBody({ error: 'ROOM_FULL', message: 'Room is full.' })).toEqual({
      ok: true,
      value: { error: 'ROOM_FULL', message: 'Room is full.' },
    });
  });

  it.each([
    ['null', null],
    ['unknown error code', { error: 'WHOOPS', message: 'Nope' }],
    ['non-string message', { error: 'ROOM_NOT_FOUND', message: 123 }],
    ['extra key', { error: 'ROOM_NOT_FOUND', message: 'Missing', extra: true }],
  ])('rejects invalid API error body: %s', (_label, payload) => {
    expect(parseApiErrorBody(payload).ok).toBe(false);
  });
});

describe('parseRoomSessionResponse', () => {
  it('accepts valid create and join room session responses', () => {
    const payload = {
      code: 'ABCD23',
      playerId: 'p1',
      sessionToken: 'tok-abc-123',
      room: makeRoom(),
    };
    expect(parseRoomSessionResponse(payload)).toEqual({
      ok: true,
      value: payload,
    });
  });

  it.each([
    ['non-object', 'bad'],
    ['invalid room code', { code: 'BAD01O', playerId: 'p1', sessionToken: 'tok', room: makeRoom() }],
    ['mismatched room.code', { code: 'ABCD23', playerId: 'p1', sessionToken: 'tok', room: makeRoom({ code: 'EFGH45' }) }],
    ['empty playerId', { code: 'ABCD23', playerId: '  ', sessionToken: 'tok', room: makeRoom() }],
    ['empty sessionToken', { code: 'ABCD23', playerId: 'p1', sessionToken: '', room: makeRoom() }],
    ['invalid seat color', { code: 'ABCD23', playerId: 'p1', sessionToken: 'tok', room: makeRoom({ seats: [makeSeat({ color: 'purple' as never })] }) }],
    ['invalid maxPlayers', { code: 'ABCD23', playerId: 'p1', sessionToken: 'tok', room: makeRoom({ maxPlayers: 5 as never }) }],
    ['invalid pacingMode', { code: 'ABCD23', playerId: 'p1', sessionToken: 'tok', room: makeRoom({ pacingMode: 'turbo' as never }) }],
    ['negative seq', { code: 'ABCD23', playerId: 'p1', sessionToken: 'tok', room: makeRoom({ seq: -1 }) }],
    ['extra key', { code: 'ABCD23', playerId: 'p1', sessionToken: 'tok', room: makeRoom(), extra: 1 }],
  ])('rejects invalid room session response: %s', (_label, payload) => {
    expect(parseRoomSessionResponse(payload).ok).toBe(false);
  });
});

describe('parseServerMessage', () => {
  it('defines a 64 KB server message limit', () => {
    expect(MAX_SERVER_MESSAGE_BYTES).toBe(65536);
  });

  it('parses every valid ServerMessage variant', () => {
    const match = makeScrubbedMatch();
    const room = makeRoom({ status: 'playing', seats: [makeSeat(), makeSeat({ playerId: 'p2', name: 'Bob', color: 'yellow', isHost: false })] });

    const messages = [
      { type: 'room_snapshot', seq: 1, room: makeRoom(), match: null },
      { type: 'room_snapshot', seq: 2, room, match },
      { type: 'room_updated', seq: 3, room: makeRoom() },
      {
        type: 'player_presence',
        seq: 4,
        playerId: 'p2',
        connected: false,
        botTakeover: false,
        graceDeadlineMs: 123456,
      },
      { type: 'match_started', seq: 5, room, match },
      {
        type: 'game_events',
        seq: 6,
        events: [
          { type: 'dice_rolled', playerId: 'p1', value: 6 },
          { type: 'pawn_moved', playerId: 'p1', pawnId: 'red-0', fromProgress: -1, toProgress: 0 },
        ],
        match,
        room,
        clientActionId: 'act-1',
      },
      {
        type: 'game_events',
        seq: 7,
        events: [{ type: 'turn_skipped', playerId: 'p2', reason: 'no_legal_moves' }],
        match,
        room,
      },
      { type: 'room_closed', seq: 8, reason: 'expired' },
      { type: 'error', code: 'NOT_YOUR_TURN', message: 'Wait for your turn.', clientActionId: 'act-2' },
      { type: 'error', code: 'INVALID_TOKEN', message: 'Invalid token.' },
    ];

    for (const message of messages) {
      expect(parseServerMessage(JSON.stringify(message))).toEqual({
        ok: true,
        value: message,
      });
    }
  });

  it('rejects malformed JSON, oversized payloads, unknown types, extra keys, and invalid MatchState', () => {
    expect(parseServerMessage('{not-json').ok).toBe(false);
    expect(parseServerMessage('x'.repeat(MAX_SERVER_MESSAGE_BYTES + 1))).toEqual({
      ok: false,
      error: 'MESSAGE_TOO_LARGE',
    });
    expect(parseServerMessage(JSON.stringify({ type: 'unknown', seq: 1 })).ok).toBe(false);
    expect(parseServerMessage(JSON.stringify({ type: 'room_closed', seq: 1, reason: 'expired', extra: 1 })).ok).toBe(false);
    expect(
      parseServerMessage(
        JSON.stringify({
          type: 'room_snapshot',
          seq: 1,
          room: makeRoom({ status: 'playing' }),
          match: { version: 99 },
        })
      ).ok
    ).toBe(false);
    expect(
      parseServerMessage(
        JSON.stringify({
          type: 'game_events',
          seq: 2,
          events: [{ type: 'dice_rolled', playerId: 'p1', value: 'six' }],
          match: makeScrubbedMatch(),
          room: makeRoom({ status: 'playing' }),
        })
      ).ok
    ).toBe(false);
    expect(
      parseServerMessage(
        JSON.stringify({
          type: 'error',
          code: 'NOT_REAL_CODE',
          message: 'Oops',
        })
      ).ok
    ).toBe(false);
  });

  it('exports PROMPT_TIMEOUT_MS and validates promptDeadlineMs in HTTP and WS snapshots', () => {
    expect(PROMPT_TIMEOUT_MS).toBe(60_000);

    const validWithDeadline = makeRoom({ status: 'playing', promptDeadlineMs: 1_700_000_060_000 });
    expect(
      parseServerMessage(
        JSON.stringify({ type: 'room_updated', seq: 2, room: validWithDeadline })
      )
    ).toEqual({
      ok: true,
      value: { type: 'room_updated', seq: 2, room: validWithDeadline },
    });

    const validSession = {
      code: 'ABCD23',
      playerId: 'p1',
      sessionToken: 'tok-123',
      room: makeRoom({ promptDeadlineMs: null }),
    };
    expect(parseRoomSessionResponse(validSession).ok).toBe(true);

    const missingDeadline: Record<string, unknown> = { ...makeRoom() };
    delete missingDeadline.promptDeadlineMs;
    expect(parseRoomSessionResponse({ ...validSession, room: missingDeadline }).ok).toBe(false);
    expect(
      parseServerMessage(JSON.stringify({ type: 'room_updated', seq: 2, room: missingDeadline })).ok
    ).toBe(false);

    for (const badDeadline of ['soon', NaN, Infinity, true]) {
      const badRoom = { ...makeRoom(), promptDeadlineMs: badDeadline };
      expect(parseRoomSessionResponse({ ...validSession, room: badRoom }).ok).toBe(false);
    }
    // JSON.stringify turns NaN/Infinity into null; verify non-null invalid JSON types are rejected on WS frames.
    for (const badDeadline of ['soon', true]) {
      const badRoom = { ...makeRoom(), promptDeadlineMs: badDeadline };
      expect(
        parseServerMessage(JSON.stringify({ type: 'room_updated', seq: 2, room: badRoom })).ok
      ).toBe(false);
    }
  });
});
