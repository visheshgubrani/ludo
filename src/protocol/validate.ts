import type { JsonObject, JsonValue, MatchState } from '../engine';
import {
  MAX_CLIENT_ACTION_ID_LENGTH,
  MAX_ID_LENGTH,
  MAX_NICKNAME_LENGTH,
  MAX_OUTCOME_LENGTH,
  MAX_VARIANT_ID_LENGTH,
  MAX_WS_MESSAGE_BYTES,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  type ClientMessage,
  type CreateRoomRequest,
  type JoinRoomRequest,
  type ParseResult,
} from './types';

const ROOM_CODE_CHAR_SET = new Set(ROOM_CODE_ALPHABET);
const INVISIBLE_CHAR_REGEX =
  /[\u0000-\u001F\u007F-\u009F\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g;

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function hasOnlyKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(obj).every((key) => allowedSet.has(key));
}

export function isNonEmptyString(value: unknown, maxLength?: number): value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return false;
  }
  return maxLength === undefined ? true : value.length <= maxLength;
}

export function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > 8) {
    return false;
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every((entry) => isJsonValue(entry, depth + 1));
  }
  if (isPlainObject(value)) {
    return Object.values(value).every((entry) => isJsonValue(entry, depth + 1));
  }
  return false;
}

export function isJsonObject(value: unknown): value is JsonObject {
  return isPlainObject(value) && isJsonValue(value);
}

/** Pure UTF-8 byte count without relying on Node Buffer or Hermes TextEncoder gaps. */
export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4;
        i += 1;
      } else {
        bytes += 3;
      }
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

export function normalizeRoomCode(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) {
    return false;
  }
  for (let i = 0; i < code.length; i += 1) {
    if (!ROOM_CODE_CHAR_SET.has(code[i])) {
      return false;
    }
  }
  return true;
}

export function sanitizeNickname(raw: unknown): string | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.replace(INVISIBLE_CHAR_REGEX, '').trim();
  if (cleaned.length === 0 || cleaned.length > MAX_NICKNAME_LENGTH) {
    return null;
  }
  return cleaned;
}

export function parseCreateRoomRequest(
  payload: unknown
): ParseResult<CreateRoomRequest, 'INVALID_REQUEST'> {
  if (
    !isPlainObject(payload) ||
    !hasOnlyKeys(payload, ['nickname', 'maxPlayers', 'variantId', 'pacingMode'])
  ) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  const nickname = sanitizeNickname(payload.nickname);
  if (nickname === null) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  const maxPlayers = payload.maxPlayers;
  if (maxPlayers !== 2 && maxPlayers !== 3 && maxPlayers !== 4) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  let variantId = 'classic';
  if (payload.variantId !== undefined) {
    if (!isNonEmptyString(payload.variantId, MAX_VARIANT_ID_LENGTH)) {
      return { ok: false, error: 'INVALID_REQUEST' };
    }
    variantId = payload.variantId.trim();
  }

  let pacingMode: 'balanced' | 'classic' = 'classic';
  if (payload.pacingMode !== undefined) {
    if (payload.pacingMode !== 'balanced' && payload.pacingMode !== 'classic') {
      return { ok: false, error: 'INVALID_REQUEST' };
    }
    pacingMode = payload.pacingMode;
  }

  return { ok: true, value: { nickname, maxPlayers, variantId, pacingMode } };
}

export function parseJoinRoomRequest(
  payload: unknown
): ParseResult<JoinRoomRequest, 'INVALID_REQUEST'> {
  if (!isPlainObject(payload) || !hasOnlyKeys(payload, ['nickname'])) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  const nickname = sanitizeNickname(payload.nickname);
  if (nickname === null) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  return { ok: true, value: { nickname } };
}

export function parseClientMessage(
  raw: string
): ParseResult<ClientMessage, 'INVALID_MESSAGE' | 'MESSAGE_TOO_LARGE'> {
  if (utf8ByteLength(raw) > MAX_WS_MESSAGE_BYTES) {
    return { ok: false, error: 'MESSAGE_TOO_LARGE' };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: 'INVALID_MESSAGE' };
  }

  if (!isPlainObject(parsed) || typeof parsed.type !== 'string') {
    return { ok: false, error: 'INVALID_MESSAGE' };
  }

  switch (parsed.type) {
    case 'auth':
      if (
        !hasOnlyKeys(parsed, ['type', 'sessionToken']) ||
        !isNonEmptyString(parsed.sessionToken, 128)
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'auth', sessionToken: parsed.sessionToken } };

    case 'set_ready':
      if (!hasOnlyKeys(parsed, ['type', 'ready']) || typeof parsed.ready !== 'boolean') {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'set_ready', ready: parsed.ready } };

    case 'start_match':
      if (!hasOnlyKeys(parsed, ['type'])) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'start_match' } };

    case 'roll_dice':
      if (
        !hasOnlyKeys(parsed, ['type', 'clientActionId']) ||
        !isNonEmptyString(parsed.clientActionId, MAX_CLIENT_ACTION_ID_LENGTH)
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'roll_dice', clientActionId: parsed.clientActionId } };

    case 'apply_move':
      if (
        !hasOnlyKeys(parsed, ['type', 'pawnId', 'clientActionId']) ||
        !isNonEmptyString(parsed.pawnId, MAX_ID_LENGTH) ||
        !isNonEmptyString(parsed.clientActionId, MAX_CLIENT_ACTION_ID_LENGTH)
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'apply_move',
          pawnId: parsed.pawnId,
          clientActionId: parsed.clientActionId,
        },
      };

    case 'resolve_prompt':
      if (
        !hasOnlyKeys(parsed, ['type', 'promptId', 'outcome', 'data', 'clientActionId']) ||
        !isNonEmptyString(parsed.promptId, MAX_ID_LENGTH) ||
        !isNonEmptyString(parsed.outcome, MAX_OUTCOME_LENGTH) ||
        !isNonEmptyString(parsed.clientActionId, MAX_CLIENT_ACTION_ID_LENGTH) ||
        (parsed.data !== undefined && !isJsonObject(parsed.data))
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'resolve_prompt',
          promptId: parsed.promptId,
          outcome: parsed.outcome,
          ...(parsed.data !== undefined ? { data: parsed.data } : {}),
          clientActionId: parsed.clientActionId,
        },
      };

    case 'request_sync':
      if (!hasOnlyKeys(parsed, ['type'])) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'request_sync' } };

    case 'leave_room':
      if (!hasOnlyKeys(parsed, ['type'])) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'leave_room' } };

    default:
      return { ok: false, error: 'INVALID_MESSAGE' };
  }
}

/** Scrubs PRNG seed/state on wire snapshots so clients cannot predict future dice rolls. */
export function sanitizeMatchForClient(state: MatchState): MatchState {
  return {
    ...state,
    seed: 0,
    rngState: 0,
  };
}
