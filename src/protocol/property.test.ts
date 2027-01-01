import { applyMove, createMatch, getLegalMoves, isMatchState, rollDice } from '../engine';
import { createSeededRandom } from '../engine/test-helpers';

import {
  MAX_NICKNAME_LENGTH,
  MAX_WS_MESSAGE_BYTES,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  normalizeRoomCode,
  parseClientMessage,
  sanitizeMatchForClient,
  sanitizeNickname,
  utf8ByteLength,
  type ClientMessage,
} from './index';

const INVISIBLE_PATTERN = '[\\u0000-\\u001F\\u007F-\\u009F\\u061C\\u200E\\u200F\\u202A-\\u202E\\u2066-\\u2069]';
const INVISIBLE_CHARS = new RegExp(INVISIBLE_PATTERN, 'g');
const HAS_INVISIBLE_CHAR = new RegExp(INVISIBLE_PATTERN);

function randomText(random: () => number, maxLength = 32): string {
  const pool = [
    'a',
    'Z',
    ' ',
    '\t',
    '\n',
    '\u0000',
    '\u001f',
    '\u007f',
    '\u0085',
    '\u009f',
    '\u061c',
    '\u200e',
    '\u200f',
    '\u202a',
    '\u202e',
    '\u2066',
    '\u2069',
    '-',
    '_',
    '0',
    '1',
    'O',
    'I',
    'é',
    '🎲',
  ];
  const length = Math.floor(random() * (maxLength + 1));
  let text = '';
  for (let i = 0; i < length; i += 1) {
    text += pool[Math.floor(random() * pool.length)];
  }
  return text;
}

describe('protocol properties from prior bug fixes', () => {
  it('sanitizes arbitrary nicknames idempotently and never leaves invisible controls behind', () => {
    const random = createSeededRandom(0x01020304);

    for (let i = 0; i < 400; i += 1) {
      const raw = randomText(random, 40);
      const cleaned = sanitizeNickname(raw);
      if (cleaned === null) {
        const stripped = raw.replace(INVISIBLE_CHARS, '').trim();
        expect(stripped.length === 0 || stripped.length > MAX_NICKNAME_LENGTH).toBe(true);
      } else {
        expect(cleaned).toBe(cleaned.trim());
        expect(cleaned.length).toBeGreaterThan(0);
        expect(cleaned.length).toBeLessThanOrEqual(MAX_NICKNAME_LENGTH);
        expect(HAS_INVISIBLE_CHAR.test(cleaned)).toBe(false);
        expect(sanitizeNickname(cleaned)).toBe(cleaned);
      }
    }
  });

  it('normalizes arbitrary room codes idempotently and validates exactly six alphabet characters', () => {
    const random = createSeededRandom(0x05060708);

    for (let i = 0; i < 300; i += 1) {
      const raw = randomText(random, 24);
      const normalized = normalizeRoomCode(raw);
      expect(normalizeRoomCode(normalized)).toBe(normalized);
      expect(normalized).not.toMatch(/[\s-]/);
      expect(normalized).toBe(normalized.toUpperCase());

      const validByAlphabet =
        normalized.length === ROOM_CODE_LENGTH &&
        [...normalized].every((char) => ROOM_CODE_ALPHABET.includes(char));
      expect(isValidRoomCode(normalized)).toBe(validByAlphabet);
    }

    for (let i = 0; i < 100; i += 1) {
      let code = '';
      for (let charIndex = 0; charIndex < ROOM_CODE_LENGTH; charIndex += 1) {
        code += ROOM_CODE_ALPHABET[Math.floor(random() * ROOM_CODE_ALPHABET.length)];
      }
      const noisy = ` ${code.slice(0, 2).toLowerCase()}-${code.slice(2, 4)} ${code.slice(4)} `;
      expect(normalizeRoomCode(noisy)).toBe(code);
      expect(isValidRoomCode(code)).toBe(true);
      expect(isValidRoomCode(`${code}A`)).toBe(false);
      expect(isValidRoomCode(code.slice(1))).toBe(false);
    }
  });

  it('counts UTF-8 bytes for generated 1/2/3/4-byte code points', () => {
    const random = createSeededRandom(0x090a0b0c);

    for (let i = 0; i < 200; i += 1) {
      let text = '';
      let expectedBytes = 0;
      const parts = 1 + Math.floor(random() * 20);
      for (let part = 0; part < parts; part += 1) {
        const width = 1 + Math.floor(random() * 4);
        let codePoint: number;
        if (width === 1) {
          codePoint = 0x20 + Math.floor(random() * 0x5f);
        } else if (width === 2) {
          codePoint = 0x80 + Math.floor(random() * (0x800 - 0x80));
        } else if (width === 3) {
          codePoint = 0x800 + Math.floor(random() * (0xd800 - 0x800));
        } else {
          codePoint = 0x10000 + Math.floor(random() * (0x10ffff - 0x10000) + 1);
        }
        const char = codePoint > 0xffff ? String.fromCodePoint(codePoint) : String.fromCharCode(codePoint);
        text += char;
        expectedBytes += width;
      }
      expect(utf8ByteLength(text)).toBe(expectedBytes);
      expect(utf8ByteLength(`${text}${text}`)).toBe(expectedBytes * 2);
    }
  });

  it('round-trips generated valid client messages and never throws on arbitrary frames', () => {
    const random = createSeededRandom(0x0d0e0f10);
    const token = (prefix: string) => `${prefix}-${Math.floor(random() * 1e9).toString(36)}`;
    const factories: readonly (() => ClientMessage)[] = [
      () => ({ type: 'auth', sessionToken: token('tok') }),
      () => ({ type: 'set_ready', ready: random() < 0.5 }),
      () => ({ type: 'start_match' }),
      () => ({ type: 'roll_dice', clientActionId: token('act') }),
      () => ({ type: 'apply_move', pawnId: token('pawn'), clientActionId: token('act') }),
      () => ({
        type: 'resolve_prompt',
        promptId: token('prompt'),
        outcome: random() < 0.5 ? 'truth_done' : 'dare_done',
        data: { nested: [1, null, true, token('text')] },
        clientActionId: token('act'),
      }),
      () => ({ type: 'request_sync' }),
      () => ({ type: 'leave_room' }),
    ];

    for (let i = 0; i < 200; i += 1) {
      const message = factories[Math.floor(random() * factories.length)]();
      const parsed = parseClientMessage(JSON.stringify(message));
      expect(parsed).toEqual({ ok: true, value: message });
    }

    for (let i = 0; i < 200; i += 1) {
      const raw = randomText(random, 80);
      let result: ReturnType<typeof parseClientMessage> | undefined;
      expect(() => {
        result = parseClientMessage(raw);
      }).not.toThrow();
      expect(typeof result?.ok).toBe('boolean');
    }

    const oversized = JSON.stringify({
      type: 'auth',
      sessionToken: 'a'.repeat(MAX_WS_MESSAGE_BYTES),
    });
    expect(parseClientMessage(oversized)).toEqual({ ok: false, error: 'MESSAGE_TOO_LARGE' });
  });

  it('scrubs RNG state on any reachable match without mutating the input or invalidating snapshots', () => {
    const random = createSeededRandom(0x11121314);
    const players = [
      { id: 'p1', name: 'Alice', color: 'red' as const, kind: 'human' as const },
      { id: 'p2', name: 'Bob', color: 'yellow' as const, kind: 'cpu' as const },
    ];

    for (let run = 0; run < 8; run += 1) {
      let state = createMatch({
        seed: Math.floor(random() * 0x100000000) >>> 0,
        players,
        pacingMode: run % 2 === 0 ? 'balanced' : 'classic',
      });
      for (let step = 0; step < 30; step += 1) {
        const before = JSON.stringify(state);
        const scrubbed = sanitizeMatchForClient(state);
        expect(scrubbed.seed).toBe(0);
        expect(scrubbed.rngState).toBe(0);
        expect(isMatchState(scrubbed)).toBe(true);
        expect(JSON.stringify(state)).toBe(before);
        if (state.phase === 'awaiting_roll') {
          const rolled = rollDice(state);
          if (!rolled.ok) break;
          state = rolled.state;
        } else if (state.phase === 'awaiting_move') {
          const moves = getLegalMoves(state);
          if (moves.length === 0) break;
          const moved = applyMove(state, moves[Math.floor(random() * moves.length)].pawnId);
          if (!moved.ok) break;
          state = moved.state;
        } else {
          break;
        }
      }
    }
  });
});
