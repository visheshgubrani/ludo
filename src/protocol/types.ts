import type { GameEvent, JsonObject, MatchState, PacingMode, PlayerColor } from '../engine';

export const ROOM_CODE_LENGTH = 6;
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_NICKNAME_LENGTH = 20;
export const MAX_VARIANT_ID_LENGTH = 32;
export const MAX_CLIENT_ACTION_ID_LENGTH = 64;
export const MAX_ID_LENGTH = 64;
export const MAX_OUTCOME_LENGTH = 64;
export const MAX_HTTP_BODY_BYTES = 4096;
export const MAX_WS_MESSAGE_BYTES = 8192;
export const DISCONNECT_GRACE_MS = 60_000;
export const IDLE_ROOM_TTL_MS = 30 * 60_000;
export const CPU_TAKEOVER_STEP_MS = 800;
export const PROMPT_TIMEOUT_MS = 60_000;

export type RoomStatus = 'lobby' | 'playing' | 'finished';

export interface RoomSeat {
  readonly playerId: string;
  readonly name: string;
  readonly color: PlayerColor;
  readonly isHost: boolean;
  readonly ready: boolean;
  readonly connected: boolean;
  readonly botTakeover: boolean;
  readonly graceDeadlineMs: number | null;
}

export interface RoomSnapshot {
  readonly code: string;
  readonly status: RoomStatus;
  readonly maxPlayers: 2 | 3 | 4;
  readonly variantId: string;
  readonly pacingMode: PacingMode;
  readonly hostPlayerId: string;
  readonly seats: readonly RoomSeat[];
  readonly seq: number;
  readonly promptDeadlineMs: number | null;
}

export type ApiErrorCode =
  | 'INVALID_ROOM_CODE'
  | 'INVALID_REQUEST'
  | 'PAYLOAD_TOO_LARGE'
  | 'UNSUPPORTED_VARIANT'
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'MATCH_ALREADY_STARTED'
  | 'CODE_COLLISION_EXHAUSTED'
  | 'UPGRADE_REQUIRED'
  | 'NOT_FOUND';

export interface ApiErrorBody {
  readonly error: ApiErrorCode;
  readonly message: string;
}

export type WsErrorCode =
  | 'INVALID_MESSAGE'
  | 'MESSAGE_TOO_LARGE'
  | 'AUTH_REQUIRED'
  | 'INVALID_TOKEN'
  | 'ROOM_NOT_FOUND'
  | 'INVALID_ROOM_STATUS'
  | 'HOST_ONLY'
  | 'NOT_ENOUGH_PLAYERS'
  | 'PLAYERS_NOT_READY'
  | 'NOT_YOUR_TURN'
  | 'ENGINE_ERROR'
  | 'UNSUPPORTED_VARIANT';

export interface CreateRoomRequest {
  readonly nickname: string;
  readonly maxPlayers: 2 | 3 | 4;
  readonly variantId: string;
  readonly pacingMode?: PacingMode;
}

export interface CreateRoomResponse {
  readonly code: string;
  readonly playerId: string;
  readonly sessionToken: string;
  readonly room: RoomSnapshot;
}

export interface JoinRoomRequest {
  readonly nickname: string;
}

export interface JoinRoomResponse {
  readonly code: string;
  readonly playerId: string;
  readonly sessionToken: string;
  readonly room: RoomSnapshot;
}

export type ClientMessage =
  | { readonly type: 'auth'; readonly sessionToken: string }
  | { readonly type: 'set_ready'; readonly ready: boolean }
  | { readonly type: 'start_match' }
  | { readonly type: 'roll_dice'; readonly clientActionId: string }
  | { readonly type: 'apply_move'; readonly pawnId: string; readonly clientActionId: string }
  | {
      readonly type: 'resolve_prompt';
      readonly promptId: string;
      readonly outcome: string;
      readonly data?: JsonObject;
      readonly clientActionId: string;
    }
  | { readonly type: 'request_sync' }
  | { readonly type: 'leave_room' };

export type ServerMessage =
  | {
      readonly type: 'room_snapshot';
      readonly seq: number;
      readonly room: RoomSnapshot;
      readonly match: MatchState | null;
    }
  | { readonly type: 'room_updated'; readonly seq: number; readonly room: RoomSnapshot }
  | {
      readonly type: 'player_presence';
      readonly seq: number;
      readonly playerId: string;
      readonly connected: boolean;
      readonly botTakeover: boolean;
      readonly graceDeadlineMs: number | null;
    }
  | {
      readonly type: 'match_started';
      readonly seq: number;
      readonly room: RoomSnapshot;
      readonly match: MatchState;
    }
  | {
      readonly type: 'game_events';
      readonly seq: number;
      readonly events: readonly GameEvent[];
      readonly match: MatchState;
      readonly room: RoomSnapshot;
      readonly clientActionId?: string;
    }
  | {
      readonly type: 'room_closed';
      readonly seq: number;
      readonly reason: 'empty' | 'expired' | 'all_disconnected';
    }
  | {
      readonly type: 'error';
      readonly code: WsErrorCode;
      readonly message: string;
      readonly clientActionId?: string;
    };

export type ParseResult<T, E extends string> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: E };
