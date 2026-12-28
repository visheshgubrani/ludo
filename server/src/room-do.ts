import { DurableObject } from 'cloudflare:workers';
import type { RoomSnapshot } from '../../src/protocol';
import {
  generatePlayerId,
  generateSessionToken,
  sha256Hex,
} from './crypto';
import {
  createRoomRecord,
  joinRoomRecord,
  toRoomSnapshot,
} from './room-logic';
import { initRoomSchema, loadRoom, saveRoom } from './room-storage';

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

export class RoomDurableObject extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      initRoomSchema(this.ctx.storage.sql);
    });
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
    if (created.record.expiresAtMs !== null) {
      await this.ctx.storage.setAlarm(created.record.expiresAtMs);
    }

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
    return {
      ok: true,
      code: joined.record.code,
      playerId,
      sessionToken,
      room: toRoomSnapshot(joined.record),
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
    const initialAttachment: SocketAttachment = {
      playerId: null,
      authenticated: false,
      replaced: false,
    };
    server.serializeAttachment(initialAttachment);

    return new Response(null, { status: 101, webSocket: client });
  }
}
