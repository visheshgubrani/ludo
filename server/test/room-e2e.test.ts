import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { FINISH_PROGRESS, getLegalMoves } from '../../src/engine';
import { loadRoom, saveRoom } from '../src/room-storage';
import { createHttpRoom, joinHttpRoom, openWsClient } from './ws-helpers';

describe('online room end-to-end flow', () => {
  it('runs a 2P room from create through turns, reconnect sync, finish, and stays under 15 ms local turn sync', async () => {
    const room = await createHttpRoom('Alice', 2);
    const bobJoin = await joinHttpRoom(room.code, 'Bob');

    const alice = await openWsClient(room.code);
    const bob = await openWsClient(room.code);
    alice.send({ type: 'auth', sessionToken: room.sessionToken });
    bob.send({ type: 'auth', sessionToken: bobJoin.sessionToken });
    await alice.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    await bob.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    bob.send({ type: 'set_ready', ready: true });
    await alice.nextMessage<'room_updated'>((m) => m.type === 'room_updated');
    await bob.nextMessage<'room_updated'>((m) => m.type === 'room_updated');

    alice.send({ type: 'start_match' });
    let current = (await alice.nextMessage<'match_started'>((m) => m.type === 'match_started')).match;
    await bob.nextMessage<'match_started'>((m) => m.type === 'match_started');

    const clients = new Map([
      [room.playerId, alice],
      [bobJoin.playerId, bob],
    ]);

    const rollLatenciesMs: number[] = [];
    for (let step = 0; step < 6; step += 1) {
      const activeId = current.players[current.currentPlayerIndex].id;
      const activeClient = clients.get(activeId)!;
      const otherClient = activeId === room.playerId ? bob : alice;

      const start = performance.now();
      activeClient.send({ type: 'roll_dice', clientActionId: `e2e-roll-${step}` });
      const activeEvt = await activeClient.nextMessage<'game_events'>(
        (m) => m.type === 'game_events' && m.clientActionId === `e2e-roll-${step}`
      );
      const otherEvt = await otherClient.nextMessage<'game_events'>(
        (m) => m.type === 'game_events' && m.clientActionId === `e2e-roll-${step}`
      );
      rollLatenciesMs.push(performance.now() - start);

      expect(otherEvt.seq).toBe(activeEvt.seq);
      expect(activeEvt.match.seed).toBe(0);
      expect(activeEvt.match.rngState).toBe(0);
      current = activeEvt.match;

      if (current.phase === 'awaiting_move') {
        const legal = getLegalMoves(current);
        expect(legal.length).toBeGreaterThan(0);
        activeClient.send({
          type: 'apply_move',
          pawnId: legal[0].pawnId,
          clientActionId: `e2e-move-${step}`,
        });
        const moveEvt = await activeClient.nextMessage<'game_events'>(
          (m) => m.type === 'game_events' && m.clientActionId === `e2e-move-${step}`
        );
        await otherClient.nextMessage<'game_events'>(
          (m) => m.type === 'game_events' && m.clientActionId === `e2e-move-${step}`
        );
        current = moveEvt.match;
      }
    }

    const avgLatency =
      rollLatenciesMs.reduce((sum, value) => sum + value, 0) / rollLatenciesMs.length;
    expect(avgLatency).toBeLessThan(15);

    // Disconnect Bob mid-game, reconnect, and verify authoritative snapshot matches seq.
    bob.close();
    await alice.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === bobJoin.playerId && !m.connected
    );
    const bobBack = await openWsClient(room.code);
    bobBack.send({ type: 'auth', sessionToken: bobJoin.sessionToken });
    const recovered = await bobBack.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(recovered.match?.turnCount).toBe(current.turnCount);
    expect(recovered.match?.seed).toBe(0);
    expect(recovered.match?.rngState).toBe(0);
    expect(recovered.room.seats[1].connected).toBe(true);
    expect(recovered.room.seats[1].graceDeadlineMs).toBeNull();

    // Seed a winning final move in SQLite and verify room transitions cleanly to finished.
    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      const match = record.match!;
      const winnerId = room.playerId;
      const nearWinPawns = match.pawns.map((pawn, idx) => {
        if (pawn.playerId !== winnerId) return pawn;
        return {
          ...pawn,
          progress: idx % 4 === 0 ? FINISH_PROGRESS - 1 : FINISH_PROGRESS,
        };
      });
      saveRoom(state.storage, {
        ...record,
        match: {
          ...match,
          phase: 'awaiting_move',
          currentPlayerIndex: 0,
          lastRoll: 1,
          consecutiveSixes: 0,
          rankings: [],
          pawns: nearWinPawns,
        },
      });
    });

    alice.send({ type: 'apply_move', pawnId: 'red-0', clientActionId: 'e2e-win' });
    const winMsg = await alice.nextMessage<'game_events'>(
      (m) => m.type === 'game_events' && m.clientActionId === 'e2e-win'
    );
    const bobWinMsg = await bobBack.nextMessage<'game_events'>(
      (m) => m.type === 'game_events' && m.clientActionId === 'e2e-win'
    );
    expect(winMsg.room.status).toBe('finished');
    expect(bobWinMsg.match.phase).toBe('finished');
    expect(winMsg.events.some((e) => e.type === 'match_finished')).toBe(true);

    alice.close();
    bobBack.close();
  });
});
