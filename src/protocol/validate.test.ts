import { createMatch, isMatchState } from '../engine';
import {
  CPU_TAKEOVER_STEP_MS,
  DISCONNECT_GRACE_MS,
  IDLE_ROOM_TTL_MS,
  MAX_HTTP_BODY_BYTES,
  MAX_NICKNAME_LENGTH,
  MAX_WS_MESSAGE_BYTES,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  normalizeRoomCode,
  parseClientMessage,
  parseCreateRoomRequest,
  parseJoinRoomRequest,
  sanitizeMatchForClient,
  sanitizeNickname,
} from './index';

describe('room protocol constants', () => {
  it('defines unambiguous 32-char room code alphabet and documented limits', () => {
    expect(ROOM_CODE_LENGTH).toBe(6);
    expect(ROOM_CODE_ALPHABET).toHaveLength(32);
    expect(new Set(ROOM_CODE_ALPHABET).size).toBe(32);
    expect(ROOM_CODE_ALPHABET).not.toMatch(/[01IO]/);
    expect(MAX_NICKNAME_LENGTH).toBe(20);
    expect(MAX_HTTP_BODY_BYTES).toBe(4096);
    expect(MAX_WS_MESSAGE_BYTES).toBe(8192);
    expect(DISCONNECT_GRACE_MS).toBe(60_000);
    expect(IDLE_ROOM_TTL_MS).toBe(30 * 60_000);
    expect(CPU_TAKEOVER_STEP_MS).toBe(800);
  });
});

describe('room code and nickname helpers', () => {
  it('normalizes and validates 6-character room codes', () => {
    expect(normalizeRoomCode(' ab-cd 23 ')).toBe('ABCD23');
    expect(isValidRoomCode('ABCD23')).toBe(true);
    expect(isValidRoomCode('abcd23')).toBe(false);
    expect(isValidRoomCode('ABC023')).toBe(false);
    expect(isValidRoomCode('ABCIO2')).toBe(false);
    expect(isValidRoomCode('ABCD2')).toBe(false);
    expect(isValidRoomCode('ABCD234')).toBe(false);
  });

  it('sanitizes nicknames by stripping control characters, trimming, and checking length', () => {
    expect(sanitizeNickname('  Ada\u0000\u0007\nLovelace  ')).toBe('AdaLovelace');
    expect(sanitizeNickname('')).toBeNull();
    expect(sanitizeNickname('   \t\n\u007f  ')).toBeNull();
    expect(sanitizeNickname('a'.repeat(20))).toBe('a'.repeat(20));
    expect(sanitizeNickname('a'.repeat(21))).toBeNull();
  });

  it('strips C1 controls and bidi overrides while preserving visible names', () => {
    expect(sanitizeNickname('  Ada\u0085\u009f\u202e\u2066Lovelace  ')).toBe('AdaLovelace');
    expect(sanitizeNickname('\u061c\u200e\u200f\u202a\u2069')).toBeNull();
    expect(sanitizeNickname('  سلام🎲  ')).toBe('سلام🎲');
  });
});

describe('HTTP request validators', () => {
  it('parses valid create room requests and defaults variantId and pacingMode to classic', () => {
    expect(parseCreateRoomRequest({ nickname: '  Host  ', maxPlayers: 4 })).toEqual({
      ok: true,
      value: { nickname: 'Host', maxPlayers: 4, variantId: 'classic', pacingMode: 'classic' },
    });
    expect(
      parseCreateRoomRequest({
        nickname: 'Host',
        maxPlayers: 2,
        variantId: 'classic',
        pacingMode: 'balanced',
      })
    ).toEqual({
      ok: true,
      value: { nickname: 'Host', maxPlayers: 2, variantId: 'classic', pacingMode: 'balanced' },
    });
  });

  it.each([
    ['null', null],
    ['empty nickname', { nickname: '   ', maxPlayers: 2 }],
    ['nickname too long', { nickname: 'x'.repeat(21), maxPlayers: 2 }],
    ['maxPlayers too low', { nickname: 'Host', maxPlayers: 1 }],
    ['maxPlayers too high', { nickname: 'Host', maxPlayers: 5 }],
    ['non-integer maxPlayers', { nickname: 'Host', maxPlayers: 2.5 }],
    ['empty variantId', { nickname: 'Host', maxPlayers: 2, variantId: '   ' }],
    ['invalid pacingMode', { nickname: 'Host', maxPlayers: 2, pacingMode: 'turbo' }],
    ['unknown field', { nickname: 'Host', maxPlayers: 2, extra: true }],
  ])('rejects invalid create room payload: %s', (_label, payload) => {
    const result = parseCreateRoomRequest(payload);
    expect(result.ok).toBe(false);
  });

  it('parses valid join room requests and rejects invalid ones', () => {
    expect(parseJoinRoomRequest({ nickname: ' Guest\u001b ' })).toEqual({
      ok: true,
      value: { nickname: 'Guest' },
    });
    expect(parseJoinRoomRequest({ nickname: '' }).ok).toBe(false);
    expect(parseJoinRoomRequest({ nickname: 'Guest', admin: true }).ok).toBe(false);
    expect(parseJoinRoomRequest([]).ok).toBe(false);
  });
});

describe('WebSocket client message validator', () => {
  it.each([
    [
      'auth',
      { type: 'auth', sessionToken: 'a'.repeat(64) },
      { type: 'auth', sessionToken: 'a'.repeat(64) },
    ],
    ['set_ready', { type: 'set_ready', ready: true }, { type: 'set_ready', ready: true }],
    ['start_match', { type: 'start_match' }, { type: 'start_match' }],
    [
      'roll_dice',
      { type: 'roll_dice', clientActionId: 'act-1' },
      { type: 'roll_dice', clientActionId: 'act-1' },
    ],
    [
      'apply_move',
      { type: 'apply_move', pawnId: 'red-0', clientActionId: 'act-2' },
      { type: 'apply_move', pawnId: 'red-0', clientActionId: 'act-2' },
    ],
    [
      'resolve_prompt',
      {
        type: 'resolve_prompt',
        promptId: 'p-1',
        outcome: 'completed',
        data: { skipped: false },
        clientActionId: 'act-3',
      },
      {
        type: 'resolve_prompt',
        promptId: 'p-1',
        outcome: 'completed',
        data: { skipped: false },
        clientActionId: 'act-3',
      },
    ],
    ['request_sync', { type: 'request_sync' }, { type: 'request_sync' }],
    ['leave_room', { type: 'leave_room' }, { type: 'leave_room' }],
  ])('accepts valid %s message', (_label, payload, expected) => {
    expect(parseClientMessage(JSON.stringify(payload))).toEqual({
      ok: true,
      value: expected,
    });
  });

  it('rejects oversized frames beyond 8 KB', () => {
    const oversized = JSON.stringify({ type: 'auth', sessionToken: 'a'.repeat(MAX_WS_MESSAGE_BYTES) });
    expect(parseClientMessage(oversized)).toEqual({
      ok: false,
      error: 'MESSAGE_TOO_LARGE',
    });
  });

  it('measures UTF-8 byte length rather than UTF-16 code unit count', () => {
    // 4 bytes per emoji: 2050 emojis = 8200 UTF-8 bytes > 8192 even though .length is ~4120.
    const raw = JSON.stringify({ type: 'auth', sessionToken: '🎲'.repeat(2050) });
    expect(raw.length).toBeLessThan(MAX_WS_MESSAGE_BYTES);
    expect(parseClientMessage(raw)).toEqual({
      ok: false,
      error: 'MESSAGE_TOO_LARGE',
    });
  });

  it.each([
    ['malformed JSON', '{bad json'],
    ['array', '[]'],
    ['unknown type', JSON.stringify({ type: 'hack' })],
    ['auth missing token', JSON.stringify({ type: 'auth' })],
    ['auth empty token', JSON.stringify({ type: 'auth', sessionToken: '   ' })],
    ['auth unknown field', JSON.stringify({ type: 'auth', sessionToken: 'abc', extra: 1 })],
    ['set_ready non-boolean', JSON.stringify({ type: 'set_ready', ready: 'yes' })],
    ['roll_dice missing action id', JSON.stringify({ type: 'roll_dice' })],
    ['roll_dice empty action id', JSON.stringify({ type: 'roll_dice', clientActionId: '' })],
    [
      'roll_dice too-long action id',
      JSON.stringify({ type: 'roll_dice', clientActionId: 'x'.repeat(65) }),
    ],
    ['apply_move missing pawnId', JSON.stringify({ type: 'apply_move', clientActionId: 'a1' })],
    [
      'resolve_prompt non-object data',
      JSON.stringify({
        type: 'resolve_prompt',
        promptId: 'p1',
        outcome: 'done',
        data: ['bad'],
        clientActionId: 'a1',
      }),
    ],
    [
      'resolve_prompt unknown field',
      JSON.stringify({
        type: 'resolve_prompt',
        promptId: 'p1',
        outcome: 'done',
        clientActionId: 'a1',
        extra: true,
      }),
    ],
    ['start_match unknown field', JSON.stringify({ type: 'start_match', force: true })],
  ])('rejects invalid frame: %s', (_label, raw) => {
    const result = parseClientMessage(raw);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toBe('INVALID_MESSAGE');
    }
  });
});

describe('sanitizeMatchForClient', () => {
  it('scrubs seed and rngState to 0 while remaining valid under isMatchState', () => {
    const match = createMatch({
      seed: 987654321,
      players: [
        { id: 'p1', name: 'Red', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Yellow', color: 'yellow', kind: 'human' },
      ],
    });
    const scrubbed = sanitizeMatchForClient(match);
    expect(scrubbed.seed).toBe(0);
    expect(scrubbed.rngState).toBe(0);
    expect(match.seed).toBe(987654321);
    expect(match.rngState).toBe(987654321);
    expect(isMatchState(scrubbed)).toBe(true);
  });
});
