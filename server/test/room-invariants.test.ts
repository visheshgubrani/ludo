import { describe, expect, it } from 'vitest';
import { isMatchState } from '../../src/engine';
import { createSeededRandom } from '../../src/engine/test-helpers';
import { computeNextAlarmMs, processAlarmTick } from '../src/room-alarms';
import {
  createRoomRecord,
  joinRoomRecord,
  startRoomMatch,
  toRoomSnapshot,
  type RoomRecord,
} from '../src/room-logic';

function makeLobbyRecord(maxPlayers: 2 | 3 | 4, nowMs: number): RoomRecord {
  const created = createRoomRecord({
    code: 'ABCD23',
    hostPlayerId: 'p1',
    hostName: 'Host',
    hostTokenHash: 'host-token-hash',
    maxPlayers,
    variantId: 'classic',
    pacingMode: 'balanced',
    nowMs,
  });
  if (!created.ok) {
    throw new Error('Expected host room creation to succeed');
  }
  let record = created.record;
  for (let index = 2; index <= maxPlayers; index += 1) {
    const joined = joinRoomRecord(record, {
      playerId: `p${index}`,
      name: `Guest ${index}`,
      tokenHash: `guest-token-hash-${index}`,
      nowMs,
    });
    if (!joined.ok) {
      throw new Error('Expected lobby join to succeed');
    }
    record = joined.record;
  }
  return record;
}

describe('room properties from prior bug fixes', () => {
  it('never uses finished-room seat grace deadlines as alarms and clears them on tick', () => {
    const random = createSeededRandom(0xf1a15);

    for (let i = 0; i < 80; i += 1) {
      const lobby = makeLobbyRecord((2 + Math.floor(random() * 3)) as 2 | 3 | 4, 1000);
      const readyLobby: RoomRecord = {
        ...lobby,
        seats: lobby.seats.map((seat) => ({ ...seat, ready: true })),
      };
      const started = startRoomMatch(readyLobby, readyLobby.hostPlayerId, i + 1, 1000);
      expect(started.ok).toBe(true);
      if (!started.ok) continue;

      const expiresAtMs = random() < 0.2 ? null : 50_000 + Math.floor(random() * 100_000);
      const graceBase = 1000 + Math.floor(random() * 40_000);
      const record: RoomRecord = {
        ...started.record,
        status: 'finished',
        expiresAtMs,
        cpuStepAtMs: null,
        promptDeadlineMs: null,
        seats: started.record.seats.map((seat, index) => ({
          ...seat,
          connected: random() < 0.5,
          graceDeadlineMs: random() < 0.7 ? graceBase - index * 1000 : null,
        })),
      };

      expect(computeNextAlarmMs(record)).toBe(expiresAtMs);

      const nowMs =
        expiresAtMs === null
          ? 1_000_000
          : expiresAtMs + (random() < 0.5 ? -1 : 1);
      const outcome = processAlarmTick(record, nowMs, 999);

      if (expiresAtMs !== null && expiresAtMs <= nowMs) {
        expect(outcome).toEqual({
          kind: 'closed',
          reason: 'expired',
          seq: record.seq + 1,
        });
      } else {
        expect(outcome.kind).toBe('updated');
        if (outcome.kind === 'updated') {
          expect(outcome.record.seats.every((seat) => seat.graceDeadlineMs === null)).toBe(true);
          expect(outcome.messages).toEqual([]);
          expect(computeNextAlarmMs(outcome.record)).toBe(expiresAtMs);
        }
      }
    }
  });

  it('starts a valid playing match only when host, enough seats, and all guests ready', () => {
    const random = createSeededRandom(0x57a27);

    for (let i = 0; i < 120; i += 1) {
      const maxPlayers = (2 + Math.floor(random() * 3)) as 2 | 3 | 4;
      const lobby = makeLobbyRecord(maxPlayers, 1000);
      const record: RoomRecord = {
        ...lobby,
        variantId: random() < 0.5 ? 'classic' : 'truth-or-dare',
        pacingMode: random() < 0.5 ? 'balanced' : 'classic',
        seats: lobby.seats.map((seat) => ({
          ...seat,
          ready: seat.isHost ? random() < 0.5 : random() < 0.5,
        })),
      };
      const actor = random() < 0.7 ? record.hostPlayerId : 'p999';
      const expectedOk =
        actor === record.hostPlayerId &&
        record.seats.length >= 2 &&
        record.seats.every((seat) => seat.isHost || seat.ready);

      const started = startRoomMatch(record, actor, 1000 + i, 1000);
      expect(started.ok).toBe(expectedOk);
      if (!started.ok) continue;

      expect(started.record.status).toBe('playing');
      expect(started.record.expiresAtMs).toBeNull();
      expect(isMatchState(started.match)).toBe(true);
      expect(started.match.variantId).toBe(record.variantId);
      expect(started.match.pacingMode).toBe(record.pacingMode);
      expect(started.match.players.map((player) => player.id)).toEqual(
        record.seats.map((seat) => seat.playerId)
      );
      expect(new Set(started.match.players.map((player) => player.color)).size).toBe(
        record.seats.length
      );
    }
  });

  it('joins within capacity with unique colors and hides token hashes from snapshots', () => {
    const random = createSeededRandom(0x70cee);

    for (let i = 0; i < 80; i += 1) {
      const maxPlayers = (2 + Math.floor(random() * 3)) as 2 | 3 | 4;
      const created = createRoomRecord({
        code: 'ABCD23',
        hostPlayerId: 'p1',
        hostName: 'Host',
        hostTokenHash: `host-token-${i}`,
        maxPlayers,
        variantId: 'classic',
        pacingMode: 'classic',
        nowMs: 1000,
      });
      expect(created.ok).toBe(true);
      if (!created.ok) continue;
      let record = created.record;

      for (let attempt = 0; attempt < 6; attempt += 1) {
        const shouldFill = record.seats.length < maxPlayers;
        const joined = joinRoomRecord(record, {
          playerId: `p${attempt + 2}-${i}`,
          name: `Guest ${attempt + 2}`,
          tokenHash: `secret-token-${i}-${attempt}`,
          nowMs: 1000 + attempt,
        });

        if (!shouldFill) {
          expect(joined).toEqual({ ok: false, error: 'ROOM_FULL' });
          continue;
        }

        expect(joined.ok).toBe(true);
        if (!joined.ok) continue;
        expect(joined.record.seats).toHaveLength(record.seats.length + 1);
        expect(new Set(joined.record.seats.map((seat) => seat.color)).size).toBe(
          joined.record.seats.length
        );
        expect(joined.record.seq).toBe(record.seq + 1);

        const snapshot = toRoomSnapshot(joined.record);
        expect(JSON.stringify(snapshot)).not.toContain('secret-token');
        expect(JSON.stringify(snapshot)).not.toContain('host-token');
        expect(snapshot.seats.every((seat) => !('tokenHash' in seat))).toBe(true);
        record = joined.record;
      }
    }
  });
});
