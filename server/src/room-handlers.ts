import {
  DISCONNECT_GRACE_MS,
  PROMPT_TIMEOUT_MS,
  sanitizeMatchForClient,
  type ClientMessage,
  type ServerMessage,
  type WsErrorCode,
} from '../../src/protocol';
import { generateUint32Seed, verifyTokenHash } from './crypto';
import {
  applyPostMatchTimers,
  executeApplyMove,
  executeResolvePrompt,
  executeRollDice,
  isActiveSeatBot,
  leaveRoomSeat,
  setSeatReady,
  startRoomMatch,
  toRoomSnapshot,
  type RoomRecord,
} from './room-logic';
import {
  deleteRoom,
  getActionReceipt,
  loadRoom,
  saveActionReceipt,
  saveRoom,
} from './room-storage';

export interface RoomHandlerContext {
  readonly storage: DurableObjectStorage;
  readonly sendJson: (ws: WebSocket, message: ServerMessage | string) => void;
  readonly sendError: (
    ws: WebSocket,
    code: WsErrorCode,
    message: string,
    clientActionId?: string
  ) => void;
  readonly sendSnapshot: (ws: WebSocket, record: RoomRecord) => void;
  readonly broadcastAuthenticated: (message: ServerMessage, excludeWs?: WebSocket) => void;
  readonly syncAlarm: (record: RoomRecord | null) => Promise<void>;
  readonly closeAllSockets: (code: number, reason: string) => void;
  readonly closeLeftSocket: (ws: WebSocket) => void;
  readonly markAuthenticated: (ws: WebSocket, playerId: string) => void;
  readonly replacePlayerSockets: (playerId: string, excludingWs: WebSocket) => void;
  readonly hasOtherActiveSocket: (playerId: string, excludingWs: WebSocket) => boolean;
}

type AuthenticatedMessage = Exclude<ClientMessage, { type: 'auth' }>;
type GameplayMessage = Extract<
  AuthenticatedMessage,
  { type: 'roll_dice' | 'apply_move' | 'resolve_prompt' }
>;

async function handleLobbyMessage(
  ctx: RoomHandlerContext,
  ws: WebSocket,
  playerId: string,
  record: RoomRecord,
  message: Extract<AuthenticatedMessage, { type: 'set_ready' | 'start_match' | 'leave_room' }>
): Promise<void> {
  if (message.type === 'set_ready') {
    const result = setSeatReady(record, playerId, message.ready);
    if (!result.ok) {
      ctx.sendError(ws, result.error, `Cannot update ready state: ${result.error}.`);
      return;
    }
    saveRoom(ctx.storage, result.record);
    ctx.broadcastAuthenticated({
      type: 'room_updated',
      seq: result.record.seq,
      room: toRoomSnapshot(result.record),
    });
    return;
  }

  if (message.type === 'start_match') {
    const result = startRoomMatch(record, playerId, generateUint32Seed(), Date.now());
    if (!result.ok) {
      ctx.sendError(ws, result.error, `Cannot start match: ${result.error}.`);
      return;
    }
    saveRoom(ctx.storage, result.record);
    await ctx.syncAlarm(result.record);
    ctx.broadcastAuthenticated({
      type: 'match_started',
      seq: result.record.seq,
      room: toRoomSnapshot(result.record),
      match: sanitizeMatchForClient(result.match),
    });
    return;
  }

  const result = leaveRoomSeat(record, playerId);
  if (!result.ok) {
    ctx.sendError(ws, result.error, `Cannot leave room: ${result.error}.`);
    return;
  }
  if (result.deleted || result.record === null) {
    ctx.sendJson(ws, { type: 'room_closed', seq: record.seq + 1, reason: 'empty' });
    deleteRoom(ctx.storage);
    await ctx.syncAlarm(null);
    ctx.closeAllSockets(1000, 'room_empty');
    return;
  }
  saveRoom(ctx.storage, result.record);
  await ctx.syncAlarm(result.record);
  ctx.closeLeftSocket(ws);
  ctx.broadcastAuthenticated({
    type: 'room_updated',
    seq: result.record.seq,
    room: toRoomSnapshot(result.record),
  });
}

async function handleGameplayMessage(
  ctx: RoomHandlerContext,
  ws: WebSocket,
  playerId: string,
  record: RoomRecord,
  message: GameplayMessage
): Promise<void> {
  const sql = ctx.storage.sql;
  const cached = getActionReceipt(sql, playerId, message.clientActionId);
  if (cached !== null) {
    ctx.sendJson(ws, cached);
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
    ctx.sendError(ws, result.error, `Action rejected: ${detail}.`, message.clientActionId);
    return;
  }

  const nextRecord = applyPostMatchTimers(result.record, Date.now());

  const outbound: ServerMessage = {
    type: 'game_events',
    seq: nextRecord.seq,
    events: result.events,
    match: sanitizeMatchForClient(result.match),
    room: toRoomSnapshot(nextRecord),
    clientActionId: message.clientActionId,
  };
  const outboundJson = JSON.stringify(outbound);

  ctx.storage.transactionSync(() => {
    saveRoom(ctx.storage, nextRecord);
    saveActionReceipt(sql, playerId, message.clientActionId, nextRecord.seq, outboundJson);
  });
  await ctx.syncAlarm(nextRecord);
  ctx.broadcastAuthenticated(outbound);
}

export async function handleRoomAuth(
  ctx: RoomHandlerContext,
  ws: WebSocket,
  sessionToken: string
): Promise<void> {
  const initialRecord = loadRoom(ctx.storage.sql);
  if (initialRecord === null) {
    ctx.sendError(ws, 'ROOM_NOT_FOUND', 'Room not found.');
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
    ctx.sendError(ws, 'INVALID_TOKEN', 'Invalid session token.');
    ws.close(4001, 'invalid_token');
    return;
  }

  // Re-read after awaiting crypto.subtle so concurrent mutations are never overwritten.
  const latest = loadRoom(ctx.storage.sql);
  if (latest === null || !latest.seats.some((seat) => seat.playerId === matchedPlayerId)) {
    ctx.sendError(ws, 'ROOM_NOT_FOUND', 'Seat is no longer in this room.');
    ws.close(4004, 'seat_missing');
    return;
  }

  ctx.replacePlayerSockets(matchedPlayerId, ws);
  ctx.markAuthenticated(ws, matchedPlayerId);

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
  const isPromptActorReclaim =
    reclaimed.match?.phase === 'awaiting_prompt' &&
    reclaimed.match.pendingPrompt?.actorPlayerId === matchedPlayerId &&
    reclaimed.promptDeadlineMs === null;
  const updated: RoomRecord = isPromptActorReclaim
    ? { ...reclaimed, promptDeadlineMs: Date.now() + PROMPT_TIMEOUT_MS, cpuStepAtMs: null }
    : isActiveSeatBot(reclaimed)
      ? reclaimed
      : { ...reclaimed, cpuStepAtMs: null };
  saveRoom(ctx.storage, updated);
  await ctx.syncAlarm(updated);

  ctx.sendSnapshot(ws, updated);
  ctx.broadcastAuthenticated(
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

export async function handleRoomDisconnect(
  ctx: RoomHandlerContext,
  ws: WebSocket,
  playerId: string
): Promise<void> {
  if (ctx.hasOtherActiveSocket(playerId, ws)) {
    return;
  }

  const record = loadRoom(ctx.storage.sql);
  if (record === null) {
    return;
  }
  const seat = record.seats.find((entry) => entry.playerId === playerId);
  if (!seat) {
    return;
  }
  if (
    !seat.connected &&
    (record.status === 'finished' || seat.graceDeadlineMs !== null || seat.botTakeover)
  ) {
    return;
  }

  const graceDeadlineMs = record.status === 'finished' ? null : Date.now() + DISCONNECT_GRACE_MS;
  const updated: RoomRecord = {
    ...record,
    seq: record.seq + 1,
    seats: record.seats.map((entry) =>
      entry.playerId === playerId ? { ...entry, connected: false, graceDeadlineMs } : entry
    ),
  };
  saveRoom(ctx.storage, updated);
  await ctx.syncAlarm(updated);

  ctx.broadcastAuthenticated(
    {
      type: 'player_presence',
      seq: updated.seq,
      playerId,
      connected: false,
      botTakeover: false,
      graceDeadlineMs,
    },
    ws
  );
}

export async function handleAuthenticatedRoomMessage(
  ctx: RoomHandlerContext,
  ws: WebSocket,
  playerId: string,
  message: AuthenticatedMessage
): Promise<void> {
  const record = loadRoom(ctx.storage.sql);
  if (record === null) {
    ctx.sendError(ws, 'ROOM_NOT_FOUND', 'Room no longer exists.');
    ws.close(4004, 'room_not_found');
    return;
  }

  switch (message.type) {
    case 'request_sync':
      ctx.sendSnapshot(ws, record);
      return;

    case 'set_ready':
    case 'start_match':
    case 'leave_room':
      await handleLobbyMessage(ctx, ws, playerId, record, message);
      return;

    case 'roll_dice':
    case 'apply_move':
    case 'resolve_prompt':
      await handleGameplayMessage(ctx, ws, playerId, record, message);
  }
}
