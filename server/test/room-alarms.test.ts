import { env } from 'cloudflare:workers';
import { runDurableObjectAlarm, runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { DISCONNECT_GRACE_MS, PROMPT_TIMEOUT_MS } from '../../src/protocol';
import { loadRoom, saveRoom } from '../src/room-storage';
import { createHttpRoom, joinHttpRoom, openWsClient } from './ws-helpers';

describe('RoomDurableObject alarms (grace window, CPU takeover, expiry)', () => {
  it('cancels lobby removal when a disconnected player reconnects within 60 s', async () => {
    const room = await createHttpRoom('Host', 2);
    const guestJoin = await joinHttpRoom(room.code, 'Guest');

    const host = await openWsClient(room.code);
    const guest = await openWsClient(room.code);
    host.send({ type: 'auth', sessionToken: room.sessionToken });
    guest.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    await host.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    await guest.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    guest.close();
    const dropPresence = await host.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId && !m.connected
    );
    expect(dropPresence.graceDeadlineMs).not.toBeNull();

    // Reconnect before grace expires.
    const guestBack = await openWsClient(room.code);
    guestBack.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    const snap = await guestBack.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(snap.room.seats[1].connected).toBe(true);
    expect(snap.room.seats[1].graceDeadlineMs).toBeNull();
    expect(snap.room.seats[1].botTakeover).toBe(false);

    host.close();
    guestBack.close();
  });

  it('removes lobby seats past 60 s grace and promotes the next host', async () => {
    const room = await createHttpRoom('Host', 2);
    const guestJoin = await joinHttpRoom(room.code, 'Guest');

    const guest = await openWsClient(room.code);
    guest.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    await guest.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, {
        ...record,
        seats: record.seats.map((seat) =>
          seat.playerId === room.playerId
            ? { ...seat, connected: false, graceDeadlineMs: Date.now() - 1 }
            : seat
        ),
      });
      await state.storage.setAlarm(Date.now() - 1);
    });

    const ran = await runDurableObjectAlarm(stub);
    expect(ran).toBe(true);

    const updated = await guest.nextMessage<'room_updated'>((m) => m.type === 'room_updated');
    expect(updated.room.seats).toHaveLength(1);
    expect(updated.room.hostPlayerId).toBe(guestJoin.playerId);

    guest.close();
  });

  it('switches playing seat to CPU takeover past 60 s, executes bot step, and lets human reclaim', async () => {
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
    await host.nextMessage<'match_started'>((m) => m.type === 'match_started');
    await guest.nextMessage<'match_started'>((m) => m.type === 'match_started');

    // Expire host's disconnect grace while host is active player.
    host.close();
    await guest.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === room.playerId && !m.connected
    );

    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, {
        ...record,
        seats: record.seats.map((seat) =>
          seat.playerId === room.playerId
            ? { ...seat, graceDeadlineMs: Date.now() - 1 }
            : seat
        ),
      });
      await state.storage.setAlarm(Date.now() - 1);
    });

    await runDurableObjectAlarm(stub);

    const takeoverPresence = await guest.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === room.playerId && m.botTakeover
    );
    expect(takeoverPresence.botTakeover).toBe(true);

    const botEvents = await guest.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(botEvents.events.some((e) => e.type === 'dice_rolled')).toBe(true);
    expect(botEvents.match.seed).toBe(0);
    expect(botEvents.match.rngState).toBe(0);

    // Human reconnects and reclaims the seat.
    const hostBack = await openWsClient(room.code);
    hostBack.send({ type: 'auth', sessionToken: room.sessionToken });
    const snap = await hostBack.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(snap.room.seats[0].connected).toBe(true);
    expect(snap.room.seats[0].botTakeover).toBe(false);

    hostBack.close();
    guest.close();
  });

  it('closes and wipes rooms when all playing seats disconnect past grace or idle TTL expires', async () => {
    // 1. Idle lobby expiry
    const idleRoom = await createHttpRoom('Host', 2);
    const idleHost = await openWsClient(idleRoom.code);
    idleHost.send({ type: 'auth', sessionToken: idleRoom.sessionToken });
    await idleHost.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');

    const idleStub = env.ROOMS.getByName(idleRoom.code);
    await runInDurableObject(idleStub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, { ...record, expiresAtMs: Date.now() - 1 });
      await state.storage.setAlarm(Date.now() - 1);
    });

    await runDurableObjectAlarm(idleStub);
    const expiredMsg = await idleHost.nextMessage<'room_closed'>((m) => m.type === 'room_closed');
    expect(expiredMsg.reason).toBe('expired');
    await idleHost.waitForClose();
    await runInDurableObject(idleStub, async (_instance, state) => {
      expect(loadRoom(state.storage.sql)).toBeNull();
      expect(await state.storage.getAlarm()).toBeNull();
    });

    // 2. All seats disconnected past 60 s in an active match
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
    await host.nextMessage<'match_started'>((m) => m.type === 'match_started');
    await guest.nextMessage<'match_started'>((m) => m.type === 'match_started');

    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      const past = Date.now() - DISCONNECT_GRACE_MS;
      saveRoom(state.storage, {
        ...record,
        seats: record.seats.map((seat) => ({
          ...seat,
          connected: false,
          graceDeadlineMs: past,
        })),
      });
      await state.storage.setAlarm(Date.now() - 1);
    });

    await runDurableObjectAlarm(stub);
    await runInDurableObject(stub, async (_instance, state) => {
      expect(loadRoom(state.storage.sql)).toBeNull();
      expect(await state.storage.getAlarm()).toBeNull();
    });
  });

  it('does not arm or re-arm disconnect grace alarms in a finished room', async () => {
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
    await host.nextMessage<'match_started'>((m) => m.type === 'match_started');
    await guest.nextMessage<'match_started'>((m) => m.type === 'match_started');

    const stub = env.ROOMS.getByName(room.code);
    const futureExpiry = Date.now() + 30 * 60_000;
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, {
        ...record,
        status: 'finished',
        expiresAtMs: futureExpiry,
        cpuStepAtMs: null,
        seats: record.seats.map((seat, idx) =>
          idx === 0 ? { ...seat, connected: false, graceDeadlineMs: Date.now() - 1 } : seat
        ),
      });
      await state.storage.setAlarm(Date.now() - 1);
    });

    await runDurableObjectAlarm(stub);
    await runInDurableObject(stub, async (_instance, state) => {
      const after = loadRoom(state.storage.sql)!;
      expect(after.seats[0].graceDeadlineMs).toBeNull();
      const alarm = await state.storage.getAlarm();
      expect(alarm).toBe(futureExpiry);
    });

    // Closing the remaining socket in a finished room sets connected=false with null graceDeadlineMs.
    guest.close();
    const drop = await host.nextMessage<'player_presence'>(
      (m) => m.type === 'player_presence' && m.playerId === guestJoin.playerId && !m.connected
    );
    expect(drop.graceDeadlineMs).toBeNull();
    await runInDurableObject(stub, async (_instance, state) => {
      const after = loadRoom(state.storage.sql)!;
      expect(after.seats[1].graceDeadlineMs).toBeNull();
      expect(await state.storage.getAlarm()).toBe(futureExpiry);
    });
    host.close();
  });

  it('resolves overdue truth-or-dare prompts with timed_out, auto-skips bot prompt actors, and re-arms on reclaim', async () => {
    const room = await createHttpRoom('Host', 2, 'truth-or-dare');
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
    await host.nextMessage<'match_started'>((m) => m.type === 'match_started');
    await guest.nextMessage<'match_started'>((m) => m.type === 'match_started');

    // Stage a capture move so host captures guest on outer tile 5.
    const stub = env.ROOMS.getByName(room.code);
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      const stagedPawns = record.match!.pawns.map((pawn) => {
        if (pawn.id === 'red-0') return { ...pawn, progress: 2 };
        if (pawn.id === 'yellow-0') return { ...pawn, progress: 31 };
        return pawn;
      });
      saveRoom(state.storage, {
        ...record,
        match: {
          ...record.match!,
          phase: 'awaiting_move',
          lastRoll: 3,
          pawns: stagedPawns,
        },
      });
    });

    host.send({ type: 'apply_move', pawnId: 'red-0', clientActionId: 'cap-1' });
    const captured = await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    await guest.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(captured.match.phase).toBe('awaiting_prompt');
    expect(captured.room.promptDeadlineMs).not.toBeNull();
    const promptId = captured.match.pendingPrompt!.id;

    // Duplicate clientActionId replays the cached receipt.
    host.send({ type: 'apply_move', pawnId: 'red-0', clientActionId: 'cap-1' });
    const replayed = await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(replayed.seq).toBe(captured.seq);

    // Non-actor and system-only outcomes from clients are rejected.
    host.send({
      type: 'resolve_prompt',
      promptId,
      outcome: 'truth_done',
      clientActionId: 'bad-actor',
    });
    const wrongActorErr = await host.nextMessage<'error'>((m) => m.type === 'error');
    expect(wrongActorErr.code).toBe('NOT_YOUR_TURN');

    guest.send({
      type: 'resolve_prompt',
      promptId,
      outcome: 'timed_out',
      clientActionId: 'bad-outcome',
    });
    const badOutcomeErr = await guest.nextMessage<'error'>((m) => m.type === 'error');
    expect(badOutcomeErr.code).toBe('ENGINE_ERROR');

    // Expire the 60 s prompt deadline → timed_out resolves and grants attacker bonus roll.
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, { ...record, promptDeadlineMs: Date.now() - 1 } as typeof record);
      await state.storage.setAlarm(Date.now() - 1);
    });
    await runDurableObjectAlarm(stub);
    const timedOut = await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    await guest.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(timedOut.match.phase).toBe('awaiting_roll');
    expect(timedOut.match.currentPlayerIndex).toBe(0);
    expect(timedOut.room.promptDeadlineMs).toBeNull();
    expect(timedOut.events).toContainEqual({
      type: 'prompt_resolved',
      promptId,
      actorPlayerId: guestJoin.playerId,
      outcome: 'timed_out',
    });

    // Stage a second capture where the attacker (host) IS a bot, but victim (guest) is human → must NOT auto-skip.
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      const stagedPawns = record.match!.pawns.map((pawn) => {
        if (pawn.id === 'red-0') return { ...pawn, progress: 2 };
        if (pawn.id === 'yellow-0') return { ...pawn, progress: 31 };
        return pawn;
      });
      saveRoom(state.storage, {
        ...record,
        seats: record.seats.map((seat, idx) =>
          idx === 0 ? { ...seat, botTakeover: true } : seat
        ),
        match: {
          ...record.match!,
          phase: 'awaiting_move',
          lastRoll: 3,
          pawns: stagedPawns,
        },
      });
    });

    host.send({ type: 'apply_move', pawnId: 'red-0', clientActionId: 'cap-2' });
    const captured2 = await guest.nextMessage<'game_events'>((m) => m.type === 'game_events');
    await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(captured2.match.phase).toBe('awaiting_prompt');
    expect(captured2.room.promptDeadlineMs).not.toBeNull();
    const promptId2 = captured2.match.pendingPrompt!.id;

    // Now mark victim (guest) as botTakeover and fire alarm → auto_skipped resolves prompt.
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, {
        ...record,
        seats: record.seats.map((seat) =>
          seat.playerId === guestJoin.playerId
            ? { ...seat, connected: false, botTakeover: true }
            : seat
        ),
        promptDeadlineMs: null,
        cpuStepAtMs: Date.now() - 1,
      } as typeof record);
      await state.storage.setAlarm(Date.now() - 1);
    });
    // Wait: both seats can't be botTakeover simultaneously or room closes all_disconnected; restore host connected first.
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, {
        ...record,
        seats: record.seats.map((seat) =>
          seat.playerId === room.playerId
            ? { ...seat, connected: true, botTakeover: false }
            : seat
        ),
      });
    });
    await runDurableObjectAlarm(stub);
    const autoSkipped = await host.nextMessage<'game_events'>((m) => m.type === 'game_events');
    expect(autoSkipped.match.phase).toBe('awaiting_roll');
    expect(autoSkipped.room.promptDeadlineMs).toBeNull();
    expect(autoSkipped.events).toContainEqual({
      type: 'prompt_resolved',
      promptId: promptId2,
      actorPlayerId: guestJoin.playerId,
      outcome: 'auto_skipped',
    });

    // Reclaim during awaiting_prompt with null promptDeadlineMs re-arms 60 s deadline.
    await runInDurableObject(stub, async (_instance, state) => {
      const record = loadRoom(state.storage.sql)!;
      saveRoom(state.storage, {
        ...record,
        promptDeadlineMs: null,
        match: {
          ...record.match!,
          phase: 'awaiting_prompt',
          pendingPrompt: captured2.match.pendingPrompt,
          pendingTurn: {
            nextPlayerIndex: 0,
            nextPhase: 'awaiting_roll',
            consecutiveSixes: 0,
            bonusRollReason: 'capture',
          },
        },
      } as typeof record);
    });
    const beforeReclaim = Date.now();
    const guestBack = await openWsClient(room.code);
    guestBack.send({ type: 'auth', sessionToken: guestJoin.sessionToken });
    const snap = await guestBack.nextMessage<'room_snapshot'>((m) => m.type === 'room_snapshot');
    expect(snap.room.promptDeadlineMs).toBeGreaterThanOrEqual(beforeReclaim + PROMPT_TIMEOUT_MS - 100);

    host.close();
    guest.close();
    guestBack.close();
  });
});
