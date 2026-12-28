import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { isMatchState } from '../../src/engine';
import { MAX_WS_MESSAGE_BYTES } from '../../src/protocol';
import { loadRoom } from '../src/room-storage';
import { createHttpRoom, joinHttpRoom, openWsClient } from './ws-helpers';

describe('Hibernating WebSocket auth, lobby, and match sync', () => {
  it('rejects unauthenticated commands and closes bad tokens without leaking secrets', async () => {
    const room = await createHttpRoom('Host', 2);
    const client = await openWsClient(room.code);

    client.send({ type: 'start_match' });
    const authErr = await client.nextMessage<'error'>((m) => m.type === 'error');
    expect(authErr.code).toBe('AUTH_REQUIRED');

    const badToken = 'f'.repeat(64);
    client.send({ type: 'auth', sessionToken: badToken });
    const badErr = await client.nextMessage<'error'>((m) => m.type === 'error');
    expect(badErr.code).toBe('INVALID_TOKEN');
    expect(JSON.stringify(badErr)).not.toContain(badToken);

    const closed = await client.waitForClose();
    expect(closed.code).toBe(4001);
  });

  it('supports JSON ping/pong auto-response without waking room logic', async () => {
    const room = await createHttpRoom('Host', 2);
    const client = await openWsClient(room.code);
    client.ws.send('{"type":"ping"}');

    const pong = await new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('pong timeout')), 2000);
      client.ws.addEventListener(
        'message',
        (event) => {
          clearTimeout(timer);
          resolve(String(event.data));
        },
        { once: true }
      );
    });
    expect(pong).toBe('{"type":"pong"}');
    client.close();
  });

  it('syncs lobby join, ready toggle, leave with host promotion, and empty room deletion', async () => {
    const room = await createHttpRoom('Host', 2);
    const host = await openWsClient(room.code);
    host.send({ type: 'auth', sessionToken: room.sessionToken });
    const hostSnap = await host.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(hostSnap.room.seats[0].connected).toBe(true);

    const guestJoin = await joinHttpRoom(room.code, 'Guest');
    const updatedAfterJoin = await host.nextMessage<'room_updated'>((m) => m.type === 'room_updated');
    expect(updatedAfterJoin.room.seats).toHaveLength(2);

    const guest = await openWsClient(room.code);
    guest.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    await guest.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    const presence = await host.nextMessage<'player_presence'>((m) => m.type === 'player_presence');
    expect(presence.playerId).toBe(guestJoin.playerId);
    expect(presence.connected).toBe(true);

    guest.send({ type: 'set_ready', ready: true });
    const readyMsg = await host.nextMessage<'room_updated'>((m) => m.type === 'room_updated');
    expect(readyMsg.room.seats[1].ready).toBe(true);
    await guest.nextMessage<'room_updated'>((m) => m.type === 'room_updated');

    // Host leaves lobby -> guest becomes host.
    host.send({ type: 'leave_room' });
    const afterHostLeft = await guest.nextMessage<'room_updated'>(
      (m) => m.type === 'room_updated' && m.room.hostPlayerId === guestJoin.playerId
    );
    expect(afterHostLeft.room.hostPlayerId).toBe(guestJoin.playerId);
    await host.waitForClose();

    // Last player leaves lobby -> room closed and SQLite wiped.
    guest.send({ type: 'leave_room' });
    const closedMsg = await guest.nextMessage<'room_closed'>((m) => m.type === 'room_closed');
    expect(closedMsg.reason).toBe('empty');
    await guest.waitForClose();

    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(loadRoom(state.storage.sql)).toBeNull();
    });
  });

  it('starts a match, enforces turn ownership, scrubs wire RNG state, and replays duplicate clientActionId', async () => {
    const room = await createHttpRoom('Host', 2);
    const guestJoin = await joinHttpRoom(room.code, 'Guest');

    const host = await openWsClient(room.code);
    const guest = await openWsClient(room.code);
    host.send({ type: 'auth', sessionToken: room.sessionToken });
    guest.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    await host.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    await guest.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    guest.send({ type: 'set_ready', ready: true });
    await host.nextMessage<'room_updated'>((m) => m.type === 'room_updated');
    await guest.nextMessage<'room_updated'>((m) => m.type === 'room_updated');

    host.send({ type: 'start_match' });
    const hostStarted = await host.nextMessage<'match_started'>((m) => m.type === 'match_started');
    const guestStarted = await guest.nextMessage<'match_started'>((m) => m.type === 'match_started');

    expect(hostStarted.match.seed).toBe(0);
    expect(hostStarted.match.rngState).toBe(0);
    expect(isMatchState(hostStarted.match)).toBe(true);
    expect(guestStarted.room.status).toBe('playing');

    // Out-of-turn roll rejected.
    guest.send({ type: 'roll_dice', clientActionId: 'g-early' });
    const turnErr = await guest.nextMessage<'error'>((m) => m.type === 'error');
    expect(turnErr.code).toBe('NOT_YOUR_TURN');
    expect(turnErr.clientActionId).toBe('g-early');

    // Active player rolls once, then replays exact same clientActionId.
    host.send({ type: 'roll_dice', clientActionId: 'h-roll-1' });
    const rollEvents = await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    const guestRollEvents = await guest.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(rollEvents.match.seed).toBe(0);
    expect(rollEvents.match.rngState).toBe(0);
    expect(rollEvents.events[0].type).toBe('dice_rolled');
    expect(guestRollEvents.seq).toBe(rollEvents.seq);

    host.send({ type: 'roll_dice', clientActionId: 'h-roll-1' });
    const replayed = await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(replayed.seq).toBe(rollEvents.seq);
    expect(replayed.events).toEqual(rollEvents.events);

    // SQLite holds real authoritative turnCount = 1 (not double-rolled).
    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const persisted = loadRoom(state.storage.sql);
      expect(persisted?.match?.turnCount).toBe(1);
    });

    host.close();
    guest.close();
  });

  it('replaces a prior socket on rapid reconnect without emitting a false disconnect', async () => {
    const room = await createHttpRoom('Host', 2);
    const guestJoin = await joinHttpRoom(room.code, 'Guest');

    const host = await openWsClient(room.code);
    host.send({ type: 'auth', sessionToken: room.sessionToken });
    await host.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    const guest1 = await openWsClient(room.code);
    guest1.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    await guest1.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    await host.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId
    );

    // Rapid reconnect before guest1 closes.
    const guest2 = await openWsClient(room.code);
    guest2.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    const snap2 = await guest2.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(snap2.room.seats[1].connected).toBe(true);

    const oldClose = await guest1.waitForClose();
    expect(oldClose.reason).toBe('replaced_by_reconnect');

    // Verify request_sync returns current authoritative state and seat stays connected.
    guest2.send({ type: 'request_sync' });
    const synced = await guest2.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(synced.seq).toBeGreaterThanOrEqual(snap2.seq);
    expect(synced.room.seats[1].connected).toBe(true);
    expect(synced.room.seats[1].graceDeadlineMs).toBeNull();

    // No disconnect presence event was emitted for the replaced socket.
    const falseDisconnect = host.messages.find(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId && !m.connected
    );
    expect(falseDisconnect).toBeUndefined();

    host.close();
    guest2.close();
  });

  it('rejects re-auth on an already-authenticated socket and oversized binary frames', async () => {
    const room = await createHttpRoom('Host', 2);
    const guestJoin = await joinHttpRoom(room.code, 'Guest');

    const host = await openWsClient(room.code);
    host.send({ type: 'auth', sessionToken: room.sessionToken });
    await host.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    // Attempt to switch identity on the already-authenticated socket.
    host.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    const reAuthErr = await host.nextMessage<'error'>((m) => m.type === 'error');
    expect(reAuthErr.code).toBe('INVALID_MESSAGE');

    // Oversized binary frame rejected before JSON decode.
    host.ws.send(new Uint8Array(MAX_WS_MESSAGE_BYTES + 1));
    const sizeErr = await host.nextMessage<'error'>((m) => m.type === 'error');
    expect(sizeErr.code).toBe('MESSAGE_TOO_LARGE');

    // Host remains connected; Guest was never falsely marked connected.
    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      expect(record.seats[0].connected).toBe(true);
      expect(record.seats[1].connected).toBe(false);
    });

    host.close();
  });

  it('suppresses duplicate disconnect events when webSocketError precedes webSocketClose', async () => {
    const room = await createHttpRoom('Host', 2);
    const guestJoin = await joinHttpRoom(room.code, 'Guest');

    const host = await openWsClient(room.code);
    const guest = await openWsClient(room.code);
    host.send({ type: 'auth', sessionToken: room.sessionToken });
    guest.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    await host.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    await guest.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    await host.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId && m.connected
    );

    const stub = env.ROOMS.getByName(room.code);
    let seqAfterError = 0;
    await runInDurableObject(stub, async (instance, state) => {
      const guestSocket = state.getWebSockets().find((ws) => {
        const att = ws.deserializeAttachment() as { playerId?: string } | null;
        return att?.playerId === guestJoin.playerId;
      })!;
      await instance.webSocketError(guestSocket);
      seqAfterError = loadRoom(state.storage.sql)!.seq;
      await instance.webSocketClose(guestSocket);
      const seqAfterClose = loadRoom(state.storage.sql)!.seq;
      expect(seqAfterClose).toBe(seqAfterError);
    });

    const firstDrop = await host.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId && !m.connected
    );
    expect(firstDrop.seq).toBe(seqAfterError);
    const allDrops = host.messages.filter(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId && !m.connected
    );
    expect(allDrops).toHaveLength(0);

    host.close();
    guest.close();
  });
});
