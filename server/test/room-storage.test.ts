import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';
import { isMatchState, type VariantRules } from '../../src/engine';
import { isValidRoomCode } from '../../src/protocol';
import {
  generateRoomCode,
  generateSessionToken,
  generateUint32Seed,
  sha256Hex,
  verifyTokenHash,
} from '../src/crypto';
import {
  createRoomRecord,
  executeApplyMove,
  executeCpuTakeoverStep,
  executeResolvePrompt,
  executeRollDice,
  joinRoomRecord,
  leaveRoomSeat,
  setSeatReady,
  startRoomMatch,
  toRoomSnapshot,
} from '../src/room-logic';
import {
  deleteRoom,
  getActionReceipt,
  initRoomSchema,
  loadRoom,
  saveActionReceipt,
  saveRoom,
} from '../src/room-storage';

describe('crypto helpers', () => {
  it('generates valid 6-char room codes, 64-hex tokens, and uint32 seeds', () => {
    for (let i = 0; i < 20; i += 1) {
      expect(isValidRoomCode(generateRoomCode())).toBe(true);
    }
    const tokenA = generateSessionToken();
    const tokenB = generateSessionToken();
    expect(tokenA).toMatch(/^[0-9a-f]{64}$/);
    expect(tokenA).not.toBe(tokenB);

    const seed = generateUint32Seed();
    expect(Number.isInteger(seed)).toBe(true);
    expect(seed).toBeGreaterThanOrEqual(0);
    expect(seed).toBeLessThan(0x100000000);
  });

  it('verifies SHA-256 token hashes with constant-time comparison and rejects mismatches', async () => {
    const token = generateSessionToken();
    const hash = await sha256Hex(token);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(await verifyTokenHash(token, hash)).toBe(true);
    expect(await verifyTokenHash(`${token}x`, hash)).toBe(false);
    expect(await verifyTokenHash(generateSessionToken(), hash)).toBe(false);
    expect(await verifyTokenHash(token, 'not-a-valid-hex')).toBe(false);
  });
});

describe('room state machine', () => {
  const now = 1_700_000_000_000;

  it('creates a lobby room, strips tokenHash in snapshots, and enforces variant support', () => {
    const unsupported = createRoomRecord({
      code: 'ABCD23',
      hostPlayerId: 'p1',
      hostName: 'Host',
      hostTokenHash: 'hash1',
      maxPlayers: 4,
      variantId: 'unknown',
      nowMs: now,
    });
    expect(unsupported).toEqual({ ok: false, error: 'UNSUPPORTED_VARIANT' });

    const created = createRoomRecord({
      code: 'ABCD23',
      hostPlayerId: 'p1',
      hostName: 'Host',
      hostTokenHash: 'hash1',
      maxPlayers: 3,
      variantId: 'classic',
      nowMs: now,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    const snapshot = toRoomSnapshot(created.record);
    expect(snapshot.code).toBe('ABCD23');
    expect(snapshot.seats).toHaveLength(1);
    expect(snapshot.seats[0]).not.toHaveProperty('tokenHash');
    expect(snapshot.seats[0].isHost).toBe(true);
    expect(snapshot.seats[0].ready).toBe(true);
  });

  it('handles join limits, ready toggles, host promotion on leave, and start seat colors', () => {
    const created = createRoomRecord({
      code: 'WXYZ45',
      hostPlayerId: 'p1',
      hostName: 'Host',
      hostTokenHash: 'h1',
      maxPlayers: 2,
      variantId: 'classic',
      nowMs: now,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(startRoomMatch(created.record, 'p1', 100, now)).toEqual({
      ok: false,
      error: 'NOT_ENOUGH_PLAYERS',
    });

    const joined = joinRoomRecord(created.record, {
      playerId: 'p2',
      name: 'Guest',
      tokenHash: 'h2',
      nowMs: now + 1,
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;

    const full = joinRoomRecord(joined.record, {
      playerId: 'p3',
      name: 'Extra',
      tokenHash: 'h3',
      nowMs: now + 2,
    });
    expect(full).toEqual({ ok: false, error: 'ROOM_FULL' });

    expect(startRoomMatch(joined.record, 'p2', 100, now)).toEqual({
      ok: false,
      error: 'HOST_ONLY',
    });
    expect(startRoomMatch(joined.record, 'p1', 100, now)).toEqual({
      ok: false,
      error: 'PLAYERS_NOT_READY',
    });

    const ready = setSeatReady(joined.record, 'p2', true);
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;

    const started = startRoomMatch(ready.record, 'p1', 12345, now + 10);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.record.status).toBe('playing');
    expect(started.record.seats.map((s) => s.color)).toEqual(['red', 'yellow']);
    expect(started.record.match).not.toBeNull();
    expect(isMatchState(started.record.match!)).toBe(true);

    // Host leaving in lobby promotes next seat; last seat leaving marks room empty.
    const hostLeft = leaveRoomSeat(joined.record, 'p1');
    expect(hostLeft.ok).toBe(true);
    if (!hostLeft.ok) return;
    expect(hostLeft.deleted).toBe(false);
    expect(hostLeft.record!.hostPlayerId).toBe('p2');

    const allLeft = leaveRoomSeat(hostLeft.record!, 'p2');
    expect(allLeft.ok).toBe(true);
    if (!allLeft.ok) return;
    expect(allLeft.deleted).toBe(true);
  });

  it('enforces active turn ownership, injects CSPRNG entropy on rolls, and binds resolve_prompt actor', () => {
    const created = createRoomRecord({
      code: 'TURN23',
      hostPlayerId: 'p1',
      hostName: 'Host',
      hostTokenHash: 'h1',
      maxPlayers: 2,
      variantId: 'classic',
      nowMs: now,
    });
    if (!created.ok) throw new Error('expected ok');
    const joined = joinRoomRecord(created.record, {
      playerId: 'p2',
      name: 'Guest',
      tokenHash: 'h2',
      nowMs: now,
    });
    if (!joined.ok) throw new Error('expected ok');
    const ready = setSeatReady(joined.record, 'p2', true);
    if (!ready.ok) throw new Error('expected ok');
    const started = startRoomMatch(ready.record, 'p1', 77, now);
    if (!started.ok) throw new Error('expected ok');

    // Out-of-turn roll rejected.
    expect(executeRollDice(started.record, 'p2', 999)).toEqual({
      ok: false,
      error: 'NOT_YOUR_TURN',
    });

    // Different CSPRNG entropy produces different next rngState.
    const rollA = executeRollDice(started.record, 'p1', 11111);
    const rollB = executeRollDice(started.record, 'p1', 22222);
    expect(rollA.ok && rollB.ok).toBe(true);
    if (!rollA.ok || !rollB.ok) return;
    expect(rollA.record.match!.rngState).not.toBe(rollB.record.match!.rngState);

    // Build a prompt-pausing variant to prove resolve_prompt actor binding.
    const pauseVariant: VariantRules = {
      id: 'pause-test',
      afterMove: (state) => ({
        id: 'pr-1',
        type: 'challenge',
        actorPlayerId: state.players[state.currentPlayerIndex].id,
        targetPlayerId: null,
        payload: { question: 'test' },
      }),
    };
    const awaitingMoveRecord = {
      ...started.record,
      match: {
        ...started.record.match!,
        phase: 'awaiting_move' as const,
        lastRoll: 6,
        consecutiveSixes: 1,
      },
    };
    const moved = executeApplyMove(awaitingMoveRecord, 'p1', 'red-0', pauseVariant);
    expect(moved.ok).toBe(true);
    if (!moved.ok) return;
    expect(moved.record.match!.phase).toBe('awaiting_prompt');

    // Wrong actor cannot resolve prompt.
    expect(
      executeResolvePrompt(
        moved.record,
        'p2',
        { promptId: 'pr-1', outcome: 'done' },
        { variantOverride: pauseVariant }
      )
    ).toEqual({
      ok: false,
      error: 'NOT_YOUR_TURN',
    });

    const resolved = executeResolvePrompt(
      moved.record,
      'p1',
      { promptId: 'pr-1', outcome: 'done' },
      { variantOverride: pauseVariant }
    );
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(resolved.record.match!.phase).toBe('awaiting_roll');
  });

  it('executes one authoritative CPU takeover step when active seat has botTakeover enabled', () => {
    const created = createRoomRecord({
      code: 'BOTS23',
      hostPlayerId: 'p1',
      hostName: 'Host',
      hostTokenHash: 'h1',
      maxPlayers: 2,
      variantId: 'classic',
      nowMs: now,
    });
    if (!created.ok) throw new Error('expected ok');
    const joined = joinRoomRecord(created.record, {
      playerId: 'p2',
      name: 'Guest',
      tokenHash: 'h2',
      nowMs: now,
    });
    if (!joined.ok) throw new Error('expected ok');
    const ready = setSeatReady(joined.record, 'p2', true);
    if (!ready.ok) throw new Error('expected ok');
    const started = startRoomMatch(ready.record, 'p1', 10, now);
    if (!started.ok) throw new Error('expected ok');

    // Active human seat is ignored.
    expect(executeCpuTakeoverStep(started.record, 555)).toBeNull();

    // Mark active seat as bot takeover and run roll step.
    const botRecord = {
      ...started.record,
      seats: started.record.seats.map((seat, idx) =>
        idx === 0 ? { ...seat, botTakeover: true } : seat
      ),
    };
    const rolled = executeCpuTakeoverStep(botRecord, 555);
    expect(rolled).not.toBeNull();
    expect(rolled!.events.some((e) => e.type === 'dice_rolled')).toBe(true);
  });
});

describe('DO SQLite storage repository', () => {
  it('persists rooms, bounds action receipts, and deletes rooms cleanly inside workerd', async () => {
    const stub = env.ROOMS.getByName('STOR23');

    await runInDurableObject(stub, async (_instance, state) => {
      const sql = state.storage.sql;
      initRoomSchema(sql);
      expect(loadRoom(sql)).toBeNull();

      const created = createRoomRecord({
        code: 'STOR23',
        hostPlayerId: 'p1',
        hostName: 'Host',
        hostTokenHash: 'hash-host',
        maxPlayers: 4,
        variantId: 'classic',
        nowMs: 1_700_000_000_000,
      });
      if (!created.ok) throw new Error('expected ok');
      saveRoom(state.storage, created.record);

      const loaded = loadRoom(sql);
      expect(loaded).toEqual(created.record);

      for (let i = 1; i <= 55; i += 1) {
        saveActionReceipt(sql, 'p1', `act-${i}`, i, JSON.stringify({ seq: i }));
      }
      expect(getActionReceipt(sql, 'p1', 'act-1')).toBeNull();
      expect(getActionReceipt(sql, 'p1', 'act-55')).toEqual(JSON.stringify({ seq: 55 }));

      deleteRoom(state.storage);
      expect(loadRoom(sql)).toBeNull();
      expect(getActionReceipt(sql, 'p1', 'act-55')).toBeNull();
    });
  });

  it('migrates legacy room_meta tables missing prompt_deadline_ms without losing existing rows', async () => {
    const stub = env.ROOMS.getByName('MIGR23');
    await runInDurableObject(stub, async (_instance, state) => {
      const sql = state.storage.sql;
      sql.exec('DROP TABLE IF EXISTS room_meta');
      sql.exec('DROP TABLE IF EXISTS room_seats');
      sql.exec('DROP TABLE IF EXISTS action_receipts');
      sql.exec(`
        CREATE TABLE room_meta (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          code TEXT NOT NULL,
          status TEXT NOT NULL,
          max_players INTEGER NOT NULL,
          variant_id TEXT NOT NULL,
          host_player_id TEXT NOT NULL,
          seq INTEGER NOT NULL,
          match_json TEXT,
          expires_at_ms INTEGER,
          cpu_step_at_ms INTEGER
        );
        CREATE TABLE room_seats (
          seat_index INTEGER PRIMARY KEY,
          player_id TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          color TEXT NOT NULL,
          token_hash TEXT NOT NULL,
          ready INTEGER NOT NULL,
          connected INTEGER NOT NULL,
          bot_takeover INTEGER NOT NULL,
          grace_deadline_ms INTEGER
        );
        INSERT INTO room_meta (
          id, code, status, max_players, variant_id, host_player_id, seq, match_json, expires_at_ms, cpu_step_at_ms
        ) VALUES (1, 'MIGR23', 'lobby', 2, 'classic', 'p1', 3, NULL, 1700000000000, NULL);
        INSERT INTO room_seats (
          seat_index, player_id, name, color, token_hash, ready, connected, bot_takeover, grace_deadline_ms
        ) VALUES (0, 'p1', 'Host', 'red', 'h1', 1, 0, 0, NULL);
      `);

      initRoomSchema(sql);
      const migrated = loadRoom(sql);
      expect(migrated).not.toBeNull();
      expect(migrated!.code).toBe('MIGR23');
      expect(migrated!.seq).toBe(3);
      expect(migrated!.pacingMode).toBe('classic');
      expect((migrated as { promptDeadlineMs?: number | null }).promptDeadlineMs).toBeNull();
    });
  });

  it('persists balanced pacingMode and deploys pawn 0 when the match starts', () => {
    const created = createRoomRecord({
      code: 'BAL234',
      hostPlayerId: 'p1',
      hostName: 'Host',
      hostTokenHash: 'h1',
      maxPlayers: 2,
      variantId: 'classic',
      pacingMode: 'balanced',
      nowMs: 1_700_000_000_000,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    expect(toRoomSnapshot(created.record).pacingMode).toBe('balanced');

    const joined = joinRoomRecord(created.record, {
      playerId: 'p2',
      name: 'Guest',
      tokenHash: 'h2',
      nowMs: 1_700_000_000_000,
    });
    expect(joined.ok).toBe(true);
    if (!joined.ok) return;
    const ready = setSeatReady(joined.record, 'p2', true);
    expect(ready.ok).toBe(true);
    if (!ready.ok) return;
    const started = startRoomMatch(ready.record, 'p1', 42, 1_700_000_000_000);
    expect(started.ok).toBe(true);
    if (!started.ok) return;
    expect(started.match.pacingMode).toBe('balanced');
    expect(started.match.pawns.filter((p) => p.progress === 0)).toHaveLength(2);
  });
});
