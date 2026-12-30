import { createMatch } from '../../src/engine';
import {
  MAX_HTTP_BODY_BYTES,
  isValidRoomCode,
  normalizeRoomCode,
  parseCreateRoomRequest,
  parseJoinRoomRequest,
  type ApiErrorBody,
  type ApiErrorCode,
} from '../../src/protocol';
import { generateRoomCode } from './crypto';
import { RoomDurableObject } from './room-do';

export { RoomDurableObject };

const MAX_CREATE_RETRIES = 5;
const JOIN_ROUTE = /^\/rooms\/([^/]+)\/join$/;
const WS_ROUTE = /^\/rooms\/([^/]+)\/ws$/;

function jsonError(status: number, error: ApiErrorCode, message: string): Response {
  const body: ApiErrorBody = { error, message };
  return Response.json(body, { status });
}

function logEvent(fields: Record<string, string | number | boolean>): void {
  console.log(JSON.stringify(fields));
}

async function readBoundedJson(
  request: Request,
  maxBytes: number
): Promise<{ ok: true; value: unknown } | { ok: false; error: 'PAYLOAD_TOO_LARGE' | 'INVALID_REQUEST' }> {
  const contentLengthHeader = request.headers.get('content-length');
  if (contentLengthHeader !== null) {
    const contentLength = Number(contentLengthHeader);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      return { ok: false, error: 'PAYLOAD_TOO_LARGE' };
    }
  }

  if (request.body === null) {
    return { ok: false, error: 'INVALID_REQUEST' };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    totalBytes += value.byteLength;
    if (totalBytes > maxBytes) {
      await reader.cancel();
      return { ok: false, error: 'PAYLOAD_TOO_LARGE' };
    }
    chunks.push(value);
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    const text = new TextDecoder().decode(merged);
    return { ok: true, value: JSON.parse(text) as unknown };
  } catch {
    return { ok: false, error: 'INVALID_REQUEST' };
  }
}

async function handleCreateRoom(request: Request, env: Env): Promise<Response> {
  const body = await readBoundedJson(request, MAX_HTTP_BODY_BYTES);
  if (!body.ok) {
    return jsonError(
      400,
      body.error,
      body.error === 'PAYLOAD_TOO_LARGE' ? 'Request body exceeds 4 KB.' : 'Invalid JSON body.'
    );
  }

  const parsed = parseCreateRoomRequest(body.value);
  if (!parsed.ok) {
    return jsonError(400, 'INVALID_REQUEST', 'Invalid room creation payload.');
  }

  for (let attempt = 0; attempt < MAX_CREATE_RETRIES; attempt += 1) {
    const code = generateRoomCode();
    const stub = env.ROOMS.getByName(code);
    const result = await stub.createRoom({
      code,
      nickname: parsed.value.nickname,
      maxPlayers: parsed.value.maxPlayers,
      variantId: parsed.value.variantId,
      pacingMode: parsed.value.pacingMode,
    });

    if (result.ok) {
      logEvent({
        event: 'room_created',
        roomCode: result.code,
        maxPlayers: parsed.value.maxPlayers,
        variantId: parsed.value.variantId,
        status: 201,
      });
      return Response.json(
        {
          code: result.code,
          playerId: result.playerId,
          sessionToken: result.sessionToken,
          room: result.room,
        },
        { status: 201 }
      );
    }

    if (result.error === 'UNSUPPORTED_VARIANT') {
      return jsonError(400, 'UNSUPPORTED_VARIANT', 'Unsupported game variant.');
    }
  }

  logEvent({ event: 'room_create_collision_exhausted', status: 503 });
  return jsonError(503, 'CODE_COLLISION_EXHAUSTED', 'Could not allocate a unique room code.');
}

function safeDecodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

async function handleJoinRoom(request: Request, env: Env, rawCode: string): Promise<Response> {
  const code = normalizeRoomCode(rawCode);
  if (!isValidRoomCode(code)) {
    return jsonError(400, 'INVALID_ROOM_CODE', 'Invalid room code format.');
  }

  const body = await readBoundedJson(request, MAX_HTTP_BODY_BYTES);
  if (!body.ok) {
    return jsonError(
      400,
      body.error,
      body.error === 'PAYLOAD_TOO_LARGE' ? 'Request body exceeds 4 KB.' : 'Invalid JSON body.'
    );
  }

  const parsed = parseJoinRoomRequest(body.value);
  if (!parsed.ok) {
    return jsonError(400, 'INVALID_REQUEST', 'Invalid join room payload.');
  }

  const stub = env.ROOMS.getByName(code);
  const result = await stub.joinRoom({ nickname: parsed.value.nickname });
  if (!result.ok) {
    const status = result.error === 'ROOM_NOT_FOUND' ? 404 : 409;
    logEvent({ event: 'room_join_rejected', roomCode: code, error: result.error, status });
    return jsonError(status, result.error, `Could not join room: ${result.error}.`);
  }

  logEvent({ event: 'room_joined', roomCode: code, seats: result.room.seats.length, status: 200 });
  return Response.json({
    code: result.code,
    playerId: result.playerId,
    sessionToken: result.sessionToken,
    room: result.room,
  });
}

async function handleRoomWebSocket(
  request: Request,
  env: Env,
  rawCode: string
): Promise<Response> {
  const code = normalizeRoomCode(rawCode);
  if (!isValidRoomCode(code)) {
    return jsonError(400, 'INVALID_ROOM_CODE', 'Invalid room code format.');
  }

  if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return jsonError(426, 'UPGRADE_REQUIRED', 'Expected WebSocket upgrade.');
  }

  const stub = env.ROOMS.getByName(code);
  if (!(await stub.roomExists())) {
    return jsonError(404, 'ROOM_NOT_FOUND', 'Room not found.');
  }

  return stub.fetch(request);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const { pathname } = url;

    if (request.method === 'GET' && pathname === '/health') {
      const sample = createMatch({
        seed: 1,
        players: [
          { id: 'p1', name: 'Red', color: 'red', kind: 'human' },
          { id: 'p2', name: 'Yellow', color: 'yellow', kind: 'human' },
        ],
      });
      return Response.json({ ok: true, engineVersion: sample.version });
    }

    if (request.method === 'POST' && pathname === '/rooms') {
      return handleCreateRoom(request, env);
    }

    const joinMatch = pathname.match(JOIN_ROUTE);
    if (request.method === 'POST' && joinMatch !== null) {
      const decoded = safeDecodeSegment(joinMatch[1]);
      if (decoded === null) {
        return jsonError(400, 'INVALID_ROOM_CODE', 'Invalid room code format.');
      }
      return handleJoinRoom(request, env, decoded);
    }

    const wsMatch = pathname.match(WS_ROUTE);
    if (request.method === 'GET' && wsMatch !== null) {
      const decoded = safeDecodeSegment(wsMatch[1]);
      if (decoded === null) {
        return jsonError(400, 'INVALID_ROOM_CODE', 'Invalid room code format.');
      }
      return handleRoomWebSocket(request, env, decoded);
    }

    return jsonError(404, 'NOT_FOUND', 'Route not found.');
  },
} satisfies ExportedHandler<Env>;
