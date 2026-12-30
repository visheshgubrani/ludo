import { Platform } from 'react-native';

import type { PacingMode } from '@/engine';
import {
  type ApiErrorCode,
  type CreateRoomResponse,
  isValidRoomCode,
  normalizeRoomCode,
  parseApiErrorBody,
  parseRoomSessionResponse,
  sanitizeNickname,
} from '@/protocol';

export const ROOM_API_TIMEOUT_MS = 10_000;

export type RoomApiErrorCode =
  | ApiErrorCode
  | 'INVALID_CONFIG'
  | 'NETWORK_ERROR'
  | 'TIMEOUT'
  | 'INVALID_RESPONSE';

export type RoomApiResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly code: RoomApiErrorCode; readonly message: string };

export interface RoomApiOptions {
  readonly serverUrl?: string;
  readonly fetchImpl?: typeof fetch;
  readonly timeoutMs?: number;
}

const API_ERROR_MESSAGES: Readonly<Record<ApiErrorCode, string>> = {
  INVALID_ROOM_CODE: 'Enter a valid 6-character room code.',
  INVALID_REQUEST: 'Check your nickname and room details, then try again.',
  PAYLOAD_TOO_LARGE: 'Request was too large to send.',
  UNSUPPORTED_VARIANT: 'That game variant is not supported by the server.',
  ROOM_NOT_FOUND: 'No room found with that code.',
  ROOM_FULL: 'This room is already full.',
  MATCH_ALREADY_STARTED: 'That match has already started.',
  CODE_COLLISION_EXHAUSTED: 'Could not allocate a room code. Please try again.',
  UPGRADE_REQUIRED: 'Server expected a WebSocket connection.',
  NOT_FOUND: 'Room service endpoint was not found.',
};

export function resolveRoomServerUrl(options?: {
  readonly envUrl?: string;
  readonly isDev?: boolean;
  readonly platformOs?: string;
}): { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string } {
  const rawEnv =
    options !== undefined && 'envUrl' in options
      ? options.envUrl
      : process.env.EXPO_PUBLIC_ROOM_SERVER_URL;
  const isDev = options?.isDev ?? __DEV__;
  const platformOs = options?.platformOs ?? Platform.OS;

  const trimmed = typeof rawEnv === 'string' ? rawEnv.trim() : '';
  const candidate =
    trimmed.length > 0
      ? trimmed
      : isDev
        ? platformOs === 'android'
          ? 'http://10.0.2.2:8787'
          : 'http://localhost:8787'
        : '';

  if (candidate.length === 0) {
    return {
      ok: false,
      message: 'Online room server URL is not configured.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      message: 'Online room server URL is invalid.',
    };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      message: 'Online room server URL must use http or https.',
    };
  }

  return { ok: true, url: candidate.replace(/\/+$/, '') };
}

export function toRoomWebSocketUrl(baseHttpUrl: string, code: string): string {
  const normalizedBase = baseHttpUrl.replace(/\/+$/, '');
  const wsBase = normalizedBase.startsWith('https://')
    ? `wss://${normalizedBase.slice('https://'.length)}`
    : `ws://${normalizedBase.slice('http://'.length)}`;
  return `${wsBase}/rooms/${encodeURIComponent(normalizeRoomCode(code))}/ws`;
}

async function postRoomJson(
  path: string,
  body: Record<string, unknown>,
  options: RoomApiOptions = {}
): Promise<RoomApiResult<CreateRoomResponse>> {
  const baseUrl =
    options.serverUrl !== undefined
      ? resolveRoomServerUrl({ envUrl: options.serverUrl, isDev: false })
      : resolveRoomServerUrl();
  if (!baseUrl.ok) {
    return { ok: false, code: 'INVALID_CONFIG', message: baseUrl.message };
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? ROOM_API_TIMEOUT_MS;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl.url}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const isTimeout = error instanceof Error && error.name === 'AbortError';
    return {
      ok: false,
      code: isTimeout ? 'TIMEOUT' : 'NETWORK_ERROR',
      message: isTimeout
        ? 'Room server took too long to respond. Please try again.'
        : 'Could not reach the room server. Check your connection.',
    };
  } finally {
    clearTimeout(timeoutId);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    return {
      ok: false,
      code: 'INVALID_RESPONSE',
      message: 'Received an invalid response from the room server.',
    };
  }

  if (!response.ok) {
    const apiError = parseApiErrorBody(payload);
    if (apiError.ok) {
      return {
        ok: false,
        code: apiError.value.error,
        message: API_ERROR_MESSAGES[apiError.value.error] ?? 'Could not complete room request.',
      };
    }
    return {
      ok: false,
      code: 'INVALID_RESPONSE',
      message: `Room request failed (${response.status}).`,
    };
  }

  const session = parseRoomSessionResponse(payload);
  if (!session.ok) {
    return {
      ok: false,
      code: 'INVALID_RESPONSE',
      message: 'Received an unexpected room response from the server.',
    };
  }

  return { ok: true, value: session.value };
}

export async function createOnlineRoom(
  input: {
    readonly nickname: string;
    readonly maxPlayers: 2 | 3 | 4;
    readonly variantId?: string;
    readonly pacingMode?: PacingMode;
  },
  options?: RoomApiOptions
): Promise<RoomApiResult<CreateRoomResponse>> {
  const nickname = sanitizeNickname(input.nickname);
  if (nickname === null) {
    return {
      ok: false,
      code: 'INVALID_REQUEST',
      message: 'Enter a nickname (1–20 characters).',
    };
  }

  return postRoomJson(
    '/rooms',
    {
      nickname,
      maxPlayers: input.maxPlayers,
      variantId: input.variantId ?? 'classic',
      ...(input.pacingMode !== undefined ? { pacingMode: input.pacingMode } : {}),
    },
    options
  );
}

export async function joinOnlineRoom(
  input: {
    readonly code: string;
    readonly nickname: string;
  },
  options?: RoomApiOptions
): Promise<RoomApiResult<CreateRoomResponse>> {
  const code = normalizeRoomCode(input.code);
  if (!isValidRoomCode(code)) {
    return {
      ok: false,
      code: 'INVALID_ROOM_CODE',
      message: 'Enter a valid 6-character room code.',
    };
  }
  const nickname = sanitizeNickname(input.nickname);
  if (nickname === null) {
    return {
      ok: false,
      code: 'INVALID_REQUEST',
      message: 'Enter a nickname (1–20 characters).',
    };
  }

  return postRoomJson(`/rooms/${encodeURIComponent(code)}/join`, { nickname }, options);
}
