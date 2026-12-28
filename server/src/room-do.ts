import { DurableObject } from 'cloudflare:workers';
import {
  CPU_TAKEOVER_STEP_MS,
  DISCONNECT_GRACE_MS,
  IDLE_ROOM_TTL_MS,
  MAX_WS_MESSAGE_BYTES,
  parseClientMessage,
  sanitizeMatchForClient,
  type ClientMessage,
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
  verifyTokenHash,
} from './crypto';
import {
  createRoomRecord,
  executeApplyMove,
  executeResolvePrompt,
  executeRollDice,
  isActiveSeatBot,
  joinRoomRecord,
  leaveRoomSeat,
  setSeatReady,
  startRoomMatch,
  toRoomSnapshot,
  type RoomRecord,
} from './room-logic';
import {
  deleteRoom,
  getActionReceipt,
  initRoomSchema,
  loadRoom,
  saveActionReceipt,
  saveRoom,
} from './room-storage';

export type CreateRoomRpcResult =
  | {
      readonly ok: true;
      readonly code: string;
      readonly playerId: string;
      readonly sessionToken: string;
      readonly room: RoomSnapshot;
    }
  | { readonly ok: false; readonly error: 'CODE_EXISTS' | 'UNSUPPORTED_VARIANT' };

export type JoinRoomRpcResult =
  | {
      readonly ok: true;
      readonly code: string;
      readonly playerId: string;
      readonly sessionToken: string;
      readonly room: RoomSnapshot;
    }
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
      socket.serializeAttachment({
        playerId: att?.playerId ?? null,
        authenticated: att?.authenticated ?? false,
        replaced: true,
      } satisfies SocketAttachment);
      try {
        socket.close(code, reason);
      } catch {
        // Ignore already-closed sockets.
      }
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

  private async handleAuth(ws: WebSocket, sessionToken: string): Promise<void> {
    const initialRecord = loadRoom(this.ctx.storage.sql);
    if (initialRecord === null) {
      this.sendError(ws, 'ROOM_NOT_FOUND', 'Room not found.');
      ws.close(4004, 'room_not_found');
      return;
    }

    let matchedPlayerId: string | null = null;
    for (const seat of initialRecord.seats) {
      if (await verifyTokenHash(sessionToken, seat.tokenHash)) {
        matchedPlayerId = seat.playerId;
        break;
      }
    }

    if (matchedPlayerId === null) {
      this.sendError(ws, 'INVALID_TOKEN', 'Invalid session token.');
      ws.close(4001, 'invalid_token');
      return;
    }

    // Re-read after awaiting crypto.subtle so concurrent mutations are never overwritten.
    const latest = loadRoom(this.ctx.storage.sql);
    if (latest === null || !latest.seats.some((seat) => seat.playerId === matchedPlayerId)) {
      this.sendError(ws, 'ROOM_NOT_FOUND', 'Seat is no longer in this room.');
      ws.close(4004, 'seat_missing');
      return;
    }

    for (const existing of this.ctx.getWebSockets()) {
      if (existing === ws) {
        continue;
      }
      const att = readAttachment(existing);
      if (att?.authenticated && att.playerId === matchedPlayerId) {
        existing.serializeAttachment({
          playerId: matchedPlayerId,
          authenticated: true,
          replaced: true,
        } satisfies SocketAttachment);
        try {
          existing.close(1000, 'replaced_by_reconnect');
        } catch {
          // Ignore if already closed.
        }
      }
    }

    ws.serializeAttachment({
      playerId: matchedPlayerId,
      authenticated: true,
      replaced: false,
    } satisfies SocketAttachment);

    const updatedSeats = latest.seats.map((seat) =>
      seat.playerId === matchedPlayerId
        ? { ...seat, connected: true, botTakeover: false, graceDeadlineMs: null }
        : seat
    );
    const reclaimed: RoomRecord = {
      ...latest,
      seq: latest.seq + 1,
      seats: updatedSeats,
    };
    const updated: RoomRecord = isActiveSeatBot(reclaimed)
      ? reclaimed
      : { ...reclaimed, cpuStepAtMs: null };
    saveRoom(this.ctx.storage, updated);
    await this.syncAlarm(updated);

    this.sendSnapshot(ws, updated);
    this.broadcastAuthenticated(
      {
        type: 'player_presence',
        seq: updated.seq,
        playerId: matchedPlayerId,
        connected: true,
        botTakeover: false,
        graceDeadlineMs: null,
      },
      ws
    );
  }

  private async handleAuthenticatedMessage(
    ws: WebSocket,
    playerId: string,
    message: Exclude<ClientMessage, { type: 'auth' }>
  ): Promise<void> {
    const sql = this.ctx.storage.sql;
    const record = loadRoom(sql);
    if (record === null) {
      this.sendError(ws, 'ROOM_NOT_FOUND', 'Room no longer exists.');
      ws.close(4004, 'room_not_found');
      return;
    }

    switch (message.type) {
      case 'request_sync':
        this.sendSnapshot(ws, record);
        return;

      case 'set_ready': {
        const result = setSeatReady(record, playerId, message.ready);
        if (!result.ok) {
          this.sendError(ws, result.error, `Cannot update ready state: ${result.error}.`);
          return;
        }
        saveRoom(this.ctx.storage, result.record);
        this.broadcastAuthenticated({
          type: 'room_updated',
          seq: result.record.seq,
          room: toRoomSnapshot(result.record),
        });
        return;
      }

      case 'start_match': {
        const result = startRoomMatch(record, playerId, generateUint32Seed(), Date.now());
        if (!result.ok) {
          this.sendError(ws, result.error, `Cannot start match: ${result.error}.`);
          return;
        }
        saveRoom(this.ctx.storage, result.record);
        await this.syncAlarm(result.record);
        this.broadcastAuthenticated({
          type: 'match_started',
          seq: result.record.seq,
          room: toRoomSnapshot(result.record),
          match: sanitizeMatchForClient(result.match),
        });
        return;
      }

      case 'leave_room': {
        const result = leaveRoomSeat(record, playerId);
        if (!result.ok) {
          this.sendError(ws, result.error, `Cannot leave room: ${result.error}.`);
          return;
        }
        if (result.deleted || result.record === null) {
          sendJson(ws, { type: 'room_closed', seq: record.seq + 1, reason: 'empty' });
          deleteRoom(this.ctx.storage);
          await this.syncAlarm(null);
          this.closeAllSockets(1000, 'room_empty');
          return;
        }
        saveRoom(this.ctx.storage, result.record);
        await this.syncAlarm(result.record);
        const att = readAttachment(ws);
        ws.serializeAttachment({
          playerId: att?.playerId ?? null,
          authenticated: false,
          replaced: true,
        } satisfies SocketAttachment);
        try {
          ws.close(1000, 'left_room');
        } catch {
          // Ignore already closed.
        }
        this.broadcastAuthenticated({
          type: 'room_updated',
          seq: result.record.seq,
          room: toRoomSnapshot(result.record),
        });
        return;
      }

      case 'roll_dice':
      case 'apply_move':
      case 'resolve_prompt': {
        const cached = getActionReceipt(sql, playerId, message.clientActionId);
        if (cached !== null) {
          sendJson(ws, cached);
          return;
        }

        const result =
          message.type === 'roll_dice'
            ? executeRollDice(record, playerId, generateUint32Seed())
            : message.type === 'apply_move'
              ? executeApplyMove(record, playerId, message.pawnId)
              : executeResolvePrompt(record, playerId, {
                  promptId: message.promptId,
                  outcome: message.outcome,
                  data: message.data,
                });

        if (!result.ok) {
          const detail = result.engineError ? `${result.error}:${result.engineError}` : result.error;
          this.sendError(ws, result.error, `Action rejected: ${detail}.`, message.clientActionId);
          return;
        }

        const nowMs = Date.now();
        const nextRecord: RoomRecord =
          result.record.status === 'finished'
            ? {
                ...result.record,
                expiresAtMs: nowMs + IDLE_ROOM_TTL_MS,
                cpuStepAtMs: null,
              }
            : {
                ...result.record,
                cpuStepAtMs: isActiveSeatBot(result.record) ? nowMs + CPU_TAKEOVER_STEP_MS : null,
              };

        const outbound: ServerMessage = {
          type: 'game_events',
          seq: nextRecord.seq,
          events: result.events,
          match: sanitizeMatchForClient(result.match),
          room: toRoomSnapshot(nextRecord),
          clientActionId: message.clientActionId,
        };
        const outboundJson = JSON.stringify(outbound);

        this.ctx.storage.transactionSync(() => {
          saveRoom(this.ctx.storage, nextRecord);
          saveActionReceipt(sql, playerId, message.clientActionId, nextRecord.seq, outboundJson);
        });
        await this.syncAlarm(nextRecord);
        this.broadcastAuthenticated(outbound);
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
      await this.handleAuth(ws, parsed.value.sessionToken);
      return;
    }

    if (!att?.authenticated || att.playerId === null) {
      this.sendError(ws, 'AUTH_REQUIRED', 'Authenticate before sending room commands.');
      return;
    }

    await this.handleAuthenticatedMessage(ws, att.playerId, parsed.value);
  }

  private async handleSocketDisconnect(ws: WebSocket): Promise<void> {
    const att = readAttachment(ws);
    if (!att?.authenticated || att.replaced || att.playerId === null) {
      return;
    }
    if (this.hasOtherActiveSocket(att.playerId, ws)) {
      return;
    }

    const record = loadRoom(this.ctx.storage.sql);
    if (record === null) {
      return;
    }
    const seat = record.seats.find((entry) => entry.playerId === att.playerId);
    if (!seat) {
      return;
    }
    if (!seat.connected && (record.status === 'finished' || seat.graceDeadlineMs !== null || seat.botTakeover)) {
      return;
    }

    const graceDeadlineMs = record.status === 'finished' ? null : Date.now() + DISCONNECT_GRACE_MS;
    const updated: RoomRecord = {
      ...record,
      seq: record.seq + 1,
      seats: record.seats.map((entry) =>
        entry.playerId === att.playerId ? { ...entry, connected: false, graceDeadlineMs } : entry
      ),
    };
    saveRoom(this.ctx.storage, updated);
    await this.syncAlarm(updated);

    this.broadcastAuthenticated(
      {
        type: 'player_presence',
        seq: updated.seq,
        playerId: att.playerId,
        connected: false,
        botTakeover: false,
        graceDeadlineMs,
      },
      ws
    );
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
