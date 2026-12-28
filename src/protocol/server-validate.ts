import {
  isMatchState,
  type GameEvent,
  type JsonObject,
  type JsonValue,
  type PendingPrompt,
  type PlayerColor,
} from '../engine';
import type {
  ApiErrorBody,
  ApiErrorCode,
  CreateRoomResponse,
  ParseResult,
  RoomSeat,
  RoomSnapshot,
  RoomStatus,
  ServerMessage,
  WsErrorCode,
} from './types';
import { isValidRoomCode, utf8ByteLength } from './validate';

export const MAX_SERVER_MESSAGE_BYTES = 65536;

const API_ERROR_CODES = new Set<string>([
  'INVALID_ROOM_CODE',
  'INVALID_REQUEST',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_VARIANT',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'MATCH_ALREADY_STARTED',
  'CODE_COLLISION_EXHAUSTED',
  'UPGRADE_REQUIRED',
  'NOT_FOUND',
]);

const WS_ERROR_CODES = new Set<string>([
  'INVALID_MESSAGE',
  'MESSAGE_TOO_LARGE',
  'AUTH_REQUIRED',
  'INVALID_TOKEN',
  'ROOM_NOT_FOUND',
  'INVALID_ROOM_STATUS',
  'HOST_ONLY',
  'NOT_ENOUGH_PLAYERS',
  'PLAYERS_NOT_READY',
  'NOT_YOUR_TURN',
  'ENGINE_ERROR',
  'UNSUPPORTED_VARIANT',
]);

const PLAYER_COLORS = new Set<string>(['red', 'green', 'yellow', 'blue']);
const ROOM_STATUSES = new Set<string>(['lobby', 'playing', 'finished']);
const BONUS_ROLL_REASONS = new Set<string>(['rolled_six', 'capture', 'pawn_finished']);
const ROOM_CLOSED_REASONS = new Set<string>(['empty', 'expired', 'all_disconnected']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(obj: Record<string, unknown>, allowed: readonly string[]): boolean {
  const allowedSet = new Set(allowed);
  return Object.keys(obj).every((key) => allowedSet.has(key));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isJsonValue(value: unknown, depth = 0): value is JsonValue {
  if (depth > 8) return false;
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true;
  if (typeof value === 'number') return Number.isFinite(value);
  if (Array.isArray(value)) return value.every((entry) => isJsonValue(entry, depth + 1));
  if (isPlainObject(value)) return Object.values(value).every((entry) => isJsonValue(entry, depth + 1));
  return false;
}

function isJsonObject(value: unknown): value is JsonObject {
  return isPlainObject(value) && isJsonValue(value);
}

function isPendingPrompt(value: unknown): value is PendingPrompt {
  return (
    isPlainObject(value) &&
    hasOnlyKeys(value, ['id', 'type', 'actorPlayerId', 'targetPlayerId', 'payload']) &&
    isNonEmptyString(value.id) &&
    isNonEmptyString(value.type) &&
    isNonEmptyString(value.actorPlayerId) &&
    (value.targetPlayerId === null || isNonEmptyString(value.targetPlayerId)) &&
    isJsonObject(value.payload)
  );
}

function isGameEvent(value: unknown): value is GameEvent {
  if (!isPlainObject(value) || typeof value.type !== 'string') return false;
  switch (value.type) {
    case 'dice_rolled':
      return (
        hasOnlyKeys(value, ['type', 'playerId', 'value']) &&
        isNonEmptyString(value.playerId) &&
        typeof value.value === 'number' &&
        Number.isInteger(value.value) &&
        value.value >= 1 &&
        value.value <= 6
      );
    case 'turn_forfeited':
      return (
        hasOnlyKeys(value, ['type', 'playerId', 'reason']) &&
        isNonEmptyString(value.playerId) &&
        value.reason === 'triple_six'
      );
    case 'turn_skipped':
      return (
        hasOnlyKeys(value, ['type', 'playerId', 'reason']) &&
        isNonEmptyString(value.playerId) &&
        value.reason === 'no_legal_moves'
      );
    case 'pawn_moved':
      return (
        hasOnlyKeys(value, ['type', 'playerId', 'pawnId', 'fromProgress', 'toProgress']) &&
        isNonEmptyString(value.playerId) &&
        isNonEmptyString(value.pawnId) &&
        typeof value.fromProgress === 'number' &&
        Number.isInteger(value.fromProgress) &&
        typeof value.toProgress === 'number' &&
        Number.isInteger(value.toProgress)
      );
    case 'pawn_captured':
      return (
        hasOnlyKeys(value, [
          'type',
          'attackerPlayerId',
          'attackerPawnId',
          'capturedPlayerId',
          'capturedPawnId',
          'tile',
        ]) &&
        isNonEmptyString(value.attackerPlayerId) &&
        isNonEmptyString(value.attackerPawnId) &&
        isNonEmptyString(value.capturedPlayerId) &&
        isNonEmptyString(value.capturedPawnId) &&
        isNonNegativeInt(value.tile)
      );
    case 'bonus_roll_granted':
      return (
        hasOnlyKeys(value, ['type', 'playerId', 'reason']) &&
        isNonEmptyString(value.playerId) &&
        typeof value.reason === 'string' &&
        BONUS_ROLL_REASONS.has(value.reason)
      );
    case 'player_finished':
      return (
        hasOnlyKeys(value, ['type', 'playerId', 'rank']) &&
        isNonEmptyString(value.playerId) &&
        typeof value.rank === 'number' &&
        Number.isInteger(value.rank) &&
        value.rank >= 1
      );
    case 'turn_changed':
      return (
        hasOnlyKeys(value, ['type', 'previousPlayerId', 'nextPlayerId']) &&
        isNonEmptyString(value.previousPlayerId) &&
        isNonEmptyString(value.nextPlayerId)
      );
    case 'prompt_opened':
      return hasOnlyKeys(value, ['type', 'prompt']) && isPendingPrompt(value.prompt);
    case 'prompt_resolved':
      return (
        hasOnlyKeys(value, ['type', 'promptId', 'actorPlayerId', 'outcome']) &&
        isNonEmptyString(value.promptId) &&
        isNonEmptyString(value.actorPlayerId) &&
        isNonEmptyString(value.outcome)
      );
    case 'match_finished':
      return (
        hasOnlyKeys(value, ['type', 'rankings']) &&
        Array.isArray(value.rankings) &&
        value.rankings.every(isNonEmptyString)
      );
    default:
      return false;
  }
}

function isRoomSeat(value: unknown): value is RoomSeat {
  if (!isPlainObject(value)) return false;
  if (
    !hasOnlyKeys(value, [
      'playerId',
      'name',
      'color',
      'isHost',
      'ready',
      'connected',
      'botTakeover',
      'graceDeadlineMs',
    ])
  ) {
    return false;
  }
  return (
    isNonEmptyString(value.playerId) &&
    isNonEmptyString(value.name) &&
    typeof value.color === 'string' &&
    PLAYER_COLORS.has(value.color as PlayerColor) &&
    typeof value.isHost === 'boolean' &&
    typeof value.ready === 'boolean' &&
    typeof value.connected === 'boolean' &&
    typeof value.botTakeover === 'boolean' &&
    (value.graceDeadlineMs === null ||
      (typeof value.graceDeadlineMs === 'number' && Number.isFinite(value.graceDeadlineMs)))
  );
}

function isRoomSnapshot(value: unknown): value is RoomSnapshot {
  if (!isPlainObject(value)) return false;
  if (
    !hasOnlyKeys(value, [
      'code',
      'status',
      'maxPlayers',
      'variantId',
      'hostPlayerId',
      'seats',
      'seq',
    ])
  ) {
    return false;
  }
  return (
    typeof value.code === 'string' &&
    isValidRoomCode(value.code) &&
    typeof value.status === 'string' &&
    ROOM_STATUSES.has(value.status as RoomStatus) &&
    (value.maxPlayers === 2 || value.maxPlayers === 3 || value.maxPlayers === 4) &&
    isNonEmptyString(value.variantId) &&
    isNonEmptyString(value.hostPlayerId) &&
    Array.isArray(value.seats) &&
    value.seats.every(isRoomSeat) &&
    isNonNegativeInt(value.seq)
  );
}

export function parseApiErrorBody(
  payload: unknown
): ParseResult<ApiErrorBody, 'INVALID_RESPONSE'> {
  if (
    !isPlainObject(payload) ||
    !hasOnlyKeys(payload, ['error', 'message']) ||
    typeof payload.error !== 'string' ||
    !API_ERROR_CODES.has(payload.error) ||
    typeof payload.message !== 'string'
  ) {
    return { ok: false, error: 'INVALID_RESPONSE' };
  }
  return {
    ok: true,
    value: { error: payload.error as ApiErrorCode, message: payload.message },
  };
}

export function parseRoomSessionResponse(
  payload: unknown
): ParseResult<CreateRoomResponse, 'INVALID_RESPONSE'> {
  if (
    !isPlainObject(payload) ||
    !hasOnlyKeys(payload, ['code', 'playerId', 'sessionToken', 'room']) ||
    typeof payload.code !== 'string' ||
    !isValidRoomCode(payload.code) ||
    !isNonEmptyString(payload.playerId) ||
    !isNonEmptyString(payload.sessionToken) ||
    !isRoomSnapshot(payload.room) ||
    payload.room.code !== payload.code
  ) {
    return { ok: false, error: 'INVALID_RESPONSE' };
  }
  return {
    ok: true,
    value: {
      code: payload.code,
      playerId: payload.playerId,
      sessionToken: payload.sessionToken,
      room: payload.room,
    },
  };
}

export function parseServerMessage(
  raw: string
): ParseResult<ServerMessage, 'INVALID_MESSAGE' | 'MESSAGE_TOO_LARGE'> {
  if (utf8ByteLength(raw) > MAX_SERVER_MESSAGE_BYTES) {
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
    case 'room_snapshot':
      if (
        !hasOnlyKeys(parsed, ['type', 'seq', 'room', 'match']) ||
        !isNonNegativeInt(parsed.seq) ||
        !isRoomSnapshot(parsed.room) ||
        (parsed.match !== null && !isMatchState(parsed.match))
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'room_snapshot',
          seq: parsed.seq,
          room: parsed.room,
          match: parsed.match,
        },
      };

    case 'room_updated':
      if (
        !hasOnlyKeys(parsed, ['type', 'seq', 'room']) ||
        !isNonNegativeInt(parsed.seq) ||
        !isRoomSnapshot(parsed.room)
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return { ok: true, value: { type: 'room_updated', seq: parsed.seq, room: parsed.room } };

    case 'player_presence':
      if (
        !hasOnlyKeys(parsed, [
          'type',
          'seq',
          'playerId',
          'connected',
          'botTakeover',
          'graceDeadlineMs',
        ]) ||
        !isNonNegativeInt(parsed.seq) ||
        !isNonEmptyString(parsed.playerId) ||
        typeof parsed.connected !== 'boolean' ||
        typeof parsed.botTakeover !== 'boolean' ||
        (parsed.graceDeadlineMs !== null &&
          (typeof parsed.graceDeadlineMs !== 'number' || !Number.isFinite(parsed.graceDeadlineMs)))
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'player_presence',
          seq: parsed.seq,
          playerId: parsed.playerId,
          connected: parsed.connected,
          botTakeover: parsed.botTakeover,
          graceDeadlineMs: parsed.graceDeadlineMs,
        },
      };

    case 'match_started':
      if (
        !hasOnlyKeys(parsed, ['type', 'seq', 'room', 'match']) ||
        !isNonNegativeInt(parsed.seq) ||
        !isRoomSnapshot(parsed.room) ||
        !isMatchState(parsed.match)
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'match_started',
          seq: parsed.seq,
          room: parsed.room,
          match: parsed.match,
        },
      };

    case 'game_events':
      if (
        !hasOnlyKeys(parsed, ['type', 'seq', 'events', 'match', 'room', 'clientActionId']) ||
        !isNonNegativeInt(parsed.seq) ||
        !Array.isArray(parsed.events) ||
        !parsed.events.every(isGameEvent) ||
        !isMatchState(parsed.match) ||
        !isRoomSnapshot(parsed.room) ||
        (parsed.clientActionId !== undefined && !isNonEmptyString(parsed.clientActionId))
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'game_events',
          seq: parsed.seq,
          events: parsed.events,
          match: parsed.match,
          room: parsed.room,
          ...(parsed.clientActionId !== undefined
            ? { clientActionId: parsed.clientActionId }
            : {}),
        },
      };

    case 'room_closed':
      if (
        !hasOnlyKeys(parsed, ['type', 'seq', 'reason']) ||
        !isNonNegativeInt(parsed.seq) ||
        typeof parsed.reason !== 'string' ||
        !ROOM_CLOSED_REASONS.has(parsed.reason)
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'room_closed',
          seq: parsed.seq,
          reason: parsed.reason as 'empty' | 'expired' | 'all_disconnected',
        },
      };

    case 'error':
      if (
        !hasOnlyKeys(parsed, ['type', 'code', 'message', 'clientActionId']) ||
        typeof parsed.code !== 'string' ||
        !WS_ERROR_CODES.has(parsed.code) ||
        typeof parsed.message !== 'string' ||
        (parsed.clientActionId !== undefined && !isNonEmptyString(parsed.clientActionId))
      ) {
        return { ok: false, error: 'INVALID_MESSAGE' };
      }
      return {
        ok: true,
        value: {
          type: 'error',
          code: parsed.code as WsErrorCode,
          message: parsed.message,
          ...(parsed.clientActionId !== undefined
            ? { clientActionId: parsed.clientActionId }
            : {}),
        },
      };

    default:
      return { ok: false, error: 'INVALID_MESSAGE' };
  }
}
