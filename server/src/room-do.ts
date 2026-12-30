import { DurableObject } from 'cloudflare:workers';
import {
  MAX_WS_MESSAGE_BYTES,
  parseClientMessage,
  sanitizeMatchForClient,
  type RoomSnapshot,
  type ServerMessage,
  type WsErrorCode,
} from '../../src/protocol';
import { computeNextAlarmMs, processAlarmTick } from './room-alarms';
import {
  generatePlayerId,
  generateSessionToken,
  generateUint32Seed,
  sha256Hex,
} from './crypto';
import {
  handleAuthenticatedRoomMessage,
  handleRoomAuth,
  handleRoomDisconnect,
  type RoomHandlerContext,
} from './room-handlers';
import {
  createRoomRecord,
  joinRoomRecord,
  toRoomSnapshot,
  type RoomRecord,
} from './room-logic';
import {
  deleteRoom,
  initRoomSchema,
  loadRoom,
  saveRoom,
} from './room-storage';

interface RoomSessionSuccess {
  readonly ok: true;
  readonly code: string;
  readonly playerId: string;
  readonly sessionToken: string;
  readonly room: RoomSnapshot;
}

export type CreateRoomRpcResult =
  | RoomSessionSuccess
  | { readonly ok: false; readonly error: 'CODE_EXISTS' | 'UNSUPPORTED_VARIANT' };

export type JoinRoomRpcResult =
  | RoomSessionSuccess
  | {
      readonly ok: false;
      readonly error: 'ROOM_NOT_FOUND' | 'ROOM_FULL' | 'MATCH_ALREADY_STARTED';
    };

export interface SocketAttachment {
  readonly playerId: string | null;
  readonly authenticated: boolean;
  readonly replaced: boolean;
}

const textDecoder = new TextDecoder();

function readAttachment(ws: WebSocket): SocketAttachment | null {
  const raw = ws.deserializeAttachment();
  if (typeof raw !== 'object' || raw === null) {
    return null;
  }
  const att = raw as Partial<SocketAttachment>;
  if (
    typeof att.authenticated !== 'boolean' ||
    typeof att.replaced !== 'boolean' ||
    (att.playerId !== null && typeof att.playerId !== 'string')
  ) {
    return null;
  }
  return { playerId: att.playerId, authenticated: att.authenticated, replaced: att.replaced };
}

function setAttachment(ws: WebSocket, att: SocketAttachment): void {
  ws.serializeAttachment(att);
}

function sendJson(ws: WebSocket, message: ServerMessage | string): void {
  try {
    ws.send(typeof message === 'string' ? message : JSON.stringify(message));
  } catch {
    // Socket may have closed concurrently; close handler updates seat presence.
  }
}

export class RoomDurableObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      initRoomSchema(this.ctx.storage.sql);
    });
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair('{"type":"ping"}', '{"type":"pong"}')
    );
  }

  private broadcastAuthenticated(message: ServerMessage, excludeWs?: WebSocket): void {
    const serialized = JSON.stringify(message);
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === excludeWs) {
        continue;
      }
      const att = readAttachment(socket);
      if (att?.authenticated && !att.replaced) {
        sendJson(socket, serialized);
      }
    }
  }

  private closeAllSockets(code: number, reason: string): void {
    for (const socket of this.ctx.getWebSockets()) {
      const att = readAttachment(socket);
      this.closeSocketReplaced(socket, att?.playerId ?? null, att?.authenticated ?? false, reason, code);
    }
  }

  private hasOtherActiveSocket(playerId: string, excludingWs: WebSocket): boolean {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === excludingWs) {
        continue;
      }
      const att = readAttachment(socket);
      if (att?.authenticated && !att.replaced && att.playerId === playerId) {
        return true;
      }
    }
    return false;
  }

  private sendError(
    ws: WebSocket,
    code: WsErrorCode,
    message: string,
    clientActionId?: string
  ): void {
    sendJson(ws, {
      type: 'error',
      code,
      message,
      ...(clientActionId !== undefined ? { clientActionId } : {}),
    });
  }

  private sendSnapshot(ws: WebSocket, record: RoomRecord): void {
    sendJson(ws, {
      type: 'room_snapshot',
      seq: record.seq,
      room: toRoomSnapshot(record),
      match: record.match === null ? null : sanitizeMatchForClient(record.match),
    });
  }

  private async syncAlarm(record: RoomRecord | null): Promise<void> {
    const nextMs = computeNextAlarmMs(record);
    if (nextMs === null) {
      await this.ctx.storage.deleteAlarm();
    } else {
      await this.ctx.storage.setAlarm(nextMs);
    }
  }

  async roomExists(): Promise<boolean> {
    return loadRoom(this.ctx.storage.sql) !== null;
  }

  async createRoom(input: {
    code: string;
    nickname: string;
    maxPlayers: 2 | 3 | 4;
    variantId: string;
    pacingMode?: 'balanced' | 'classic';
  }): Promise<CreateRoomRpcResult> {
    if (loadRoom(this.ctx.storage.sql) !== null) {
      return { ok: false, error: 'CODE_EXISTS' };
    }

    const hostPlayerId = generatePlayerId();
    const sessionToken = generateSessionToken();
    const hostTokenHash = await sha256Hex(sessionToken);

    // Re-check after hashing so concurrent calls on the same code cannot overwrite each other.
    if (loadRoom(this.ctx.storage.sql) !== null) {
      return { ok: false, error: 'CODE_EXISTS' };
    }

    const created = createRoomRecord({
      code: input.code,
      hostPlayerId,
      hostName: input.nickname,
      hostTokenHash,
      maxPlayers: input.maxPlayers,
      variantId: input.variantId,
      pacingMode: input.pacingMode,
      nowMs: Date.now(),
    });
    if (!created.ok) {
      return { ok: false, error: 'UNSUPPORTED_VARIANT' };
    }

    saveRoom(this.ctx.storage, created.record);
    await this.syncAlarm(created.record);

    return {
      ok: true,
      code: input.code,
      playerId: hostPlayerId,
      sessionToken,
      room: toRoomSnapshot(created.record),
    };
  }

  async joinRoom(input: { nickname: string }): Promise<JoinRoomRpcResult> {
    if (loadRoom(this.ctx.storage.sql) === null) {
      return { ok: false, error: 'ROOM_NOT_FOUND' };
    }

    const playerId = generatePlayerId();
    const sessionToken = generateSessionToken();
    const tokenHash = await sha256Hex(sessionToken);

    const record = loadRoom(this.ctx.storage.sql);
    if (record === null) {
      return { ok: false, error: 'ROOM_NOT_FOUND' };
    }

    const joined = joinRoomRecord(record, {
      playerId,
      name: input.nickname,
      tokenHash,
      nowMs: Date.now(),
    });
    if (!joined.ok) {
      return { ok: false, error: joined.error };
    }

    saveRoom(this.ctx.storage, joined.record);
    await this.syncAlarm(joined.record);
    const snapshot = toRoomSnapshot(joined.record);
    this.broadcastAuthenticated({ type: 'room_updated', seq: snapshot.seq, room: snapshot });

    return {
      ok: true,
      code: joined.record.code,
      playerId,
      sessionToken,
      room: snapshot,
    };
  }

  async fetch(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return Response.json(
        { error: 'UPGRADE_REQUIRED', message: 'Expected WebSocket upgrade.' },
        { status: 426 }
      );
    }
    if (loadRoom(this.ctx.storage.sql) === null) {
      return Response.json(
        { error: 'ROOM_NOT_FOUND', message: 'Room not found.' },
        { status: 404 }
      );
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      playerId: null,
      authenticated: false,
      replaced: false,
    } satisfies SocketAttachment);

    return new Response(null, { status: 101, webSocket: client });
  }

  private getHandlerContext(): RoomHandlerContext {
    return {
      storage: this.ctx.storage,
      sendJson,
      sendError: (ws, code, message, clientActionId) =>
        this.sendError(ws, code, message, clientActionId),
      sendSnapshot: (ws, record) => this.sendSnapshot(ws, record),
      broadcastAuthenticated: (message, excludeWs) =>
        this.broadcastAuthenticated(message, excludeWs),
      syncAlarm: (record) => this.syncAlarm(record),
      closeAllSockets: (code, reason) => this.closeAllSockets(code, reason),
      closeLeftSocket: (ws) => this.closeSocketReplaced(ws, readAttachment(ws)?.playerId ?? null, false, 'left_room'),
      markAuthenticated: (ws, playerId) => setAttachment(ws, { playerId, authenticated: true, replaced: false }),
      replacePlayerSockets: (playerId, excludingWs) => this.replacePlayerSockets(playerId, excludingWs),
      hasOtherActiveSocket: (playerId, excludingWs) => this.hasOtherActiveSocket(playerId, excludingWs),
    };
  }

  private closeSocketReplaced(
    ws: WebSocket,
    playerId: string | null,
    authenticated: boolean,
    reason: string,
    code = 1000
  ): void {
    setAttachment(ws, { playerId, authenticated, replaced: true });
    try {
      ws.close(code, reason);
    } catch {
      // Ignore already-closed sockets.
    }
  }

  private replacePlayerSockets(playerId: string, excludingWs: WebSocket): void {
    for (const existing of this.ctx.getWebSockets()) {
      const att = readAttachment(existing);
      if (existing !== excludingWs && att?.authenticated && att.playerId === playerId) {
        this.closeSocketReplaced(existing, playerId, true, 'replaced_by_reconnect');
      }
    }
  }

  async webSocketMessage(ws: WebSocket, rawMessage: string | ArrayBuffer): Promise<void> {
    if (typeof rawMessage !== 'string' && rawMessage.byteLength > MAX_WS_MESSAGE_BYTES) {
      this.sendError(ws, 'MESSAGE_TOO_LARGE', 'Invalid WebSocket message.');
      return;
    }

    const raw = typeof rawMessage === 'string' ? rawMessage : textDecoder.decode(rawMessage);
    const parsed = parseClientMessage(raw);
    if (!parsed.ok) {
      this.sendError(ws, parsed.error, 'Invalid WebSocket message.');
      return;
    }

    const att = readAttachment(ws);
    if (att?.replaced) {
      return;
    }

    if (parsed.value.type === 'auth') {
      if (att?.authenticated) {
        this.sendError(ws, 'INVALID_MESSAGE', 'Socket is already authenticated.');
        return;
      }
      await handleRoomAuth(this.getHandlerContext(), ws, parsed.value.sessionToken);
      return;
    }

    if (!att?.authenticated || att.playerId === null) {
      this.sendError(ws, 'AUTH_REQUIRED', 'Authenticate before sending room commands.');
      return;
    }

    await handleAuthenticatedRoomMessage(this.getHandlerContext(), ws, att.playerId, parsed.value);
  }

  private async handleSocketDisconnect(ws: WebSocket): Promise<void> {
    const att = readAttachment(ws);
    if (!att?.authenticated || att.replaced || att.playerId === null) {
      return;
    }
    await handleRoomDisconnect(this.getHandlerContext(), ws, att.playerId);
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.handleSocketDisconnect(ws);
  }

  async alarm(): Promise<void> {
    const record = loadRoom(this.ctx.storage.sql);
    if (record === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    const outcome = processAlarmTick(record, Date.now(), generateUint32Seed());
    if (outcome.kind === 'closed') {
      this.broadcastAuthenticated({
        type: 'room_closed',
        seq: outcome.seq,
        reason: outcome.reason,
      });
      deleteRoom(this.ctx.storage);
      await this.syncAlarm(null);
      this.closeAllSockets(1000, outcome.reason);
      return;
    }

    saveRoom(this.ctx.storage, outcome.record);
    await this.syncAlarm(outcome.record);
    for (const message of outcome.messages) {
      this.broadcastAuthenticated(message);
    }
  }
}
