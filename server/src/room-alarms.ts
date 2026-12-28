import {
  sanitizeMatchForClient,
  type ServerMessage,
} from '../../src/protocol';
import {
  applyPostMatchTimers,
  executeCpuTakeoverStep,
  executeResolvePrompt,
  isActiveSeatBot,
  leaveRoomSeat,
  toRoomSnapshot,
  type RoomRecord,
} from './room-logic';

export type AlarmTickOutcome =
  | {
      readonly kind: 'closed';
      readonly reason: 'empty' | 'expired' | 'all_disconnected';
      readonly seq: number;
    }
  | {
      readonly kind: 'updated';
      readonly record: RoomRecord;
      readonly messages: readonly ServerMessage[];
    };

export function computeNextAlarmMs(record: RoomRecord | null): number | null {
  if (record === null) {
    return null;
  }
  const candidates = [
    record.expiresAtMs,
    record.cpuStepAtMs,
    ...(record.status === 'playing' ? [record.promptDeadlineMs] : []),
    ...(record.status === 'finished' ? [] : record.seats.map((seat) => seat.graceDeadlineMs)),
  ];
  let nextMs: number | null = null;
  for (const candidate of candidates) {
    if (candidate !== null && (nextMs === null || candidate < nextMs)) {
      nextMs = candidate;
    }
  }
  return nextMs;
}

export function processAlarmTick(
  initialRecord: RoomRecord,
  nowMs: number,
  entropySeed: number
): AlarmTickOutcome {
  let record = initialRecord;
  const messages: ServerMessage[] = [];

  if (record.status === 'lobby') {
    const expiredSeats = record.seats.filter(
      (seat) => seat.graceDeadlineMs !== null && seat.graceDeadlineMs <= nowMs
    );
    if (expiredSeats.length > 0) {
      for (const seat of expiredSeats) {
        const left = leaveRoomSeat(record, seat.playerId);
        if (!left.ok) {
          continue;
        }
        if (left.deleted || left.record === null) {
          return { kind: 'closed', reason: 'empty', seq: record.seq + 1 };
        }
        record = left.record;
      }
      messages.push({ type: 'room_updated', seq: record.seq, room: toRoomSnapshot(record) });
    }

    if (record.expiresAtMs !== null && record.expiresAtMs <= nowMs) {
      return { kind: 'closed', reason: 'expired', seq: record.seq + 1 };
    }
    return { kind: 'updated', record, messages };
  }

  if (record.status === 'finished') {
    if (record.expiresAtMs !== null && record.expiresAtMs <= nowMs) {
      return { kind: 'closed', reason: 'expired', seq: record.seq + 1 };
    }
    const clearedSeats = record.seats.some((seat) => seat.graceDeadlineMs !== null)
      ? record.seats.map((seat) =>
          seat.graceDeadlineMs === null ? seat : { ...seat, graceDeadlineMs: null }
        )
      : record.seats;
    return { kind: 'updated', record: { ...record, seats: clearedSeats }, messages };
  }

  // status === 'playing'
  const newlyTakenOver: string[] = [];
  const nextSeats = record.seats.map((seat) => {
    if (seat.graceDeadlineMs !== null && seat.graceDeadlineMs <= nowMs) {
      newlyTakenOver.push(seat.playerId);
      return { ...seat, connected: false, botTakeover: true, graceDeadlineMs: null };
    }
    return seat;
  });

  if (newlyTakenOver.length > 0) {
    record = { ...record, seq: record.seq + 1, seats: nextSeats };
    for (const playerId of newlyTakenOver) {
      messages.push({
        type: 'player_presence',
        seq: record.seq,
        playerId,
        connected: false,
        botTakeover: true,
        graceDeadlineMs: null,
      });
    }
  }

  if (record.seats.every((seat) => !seat.connected && seat.botTakeover)) {
    return { kind: 'closed', reason: 'all_disconnected', seq: record.seq + 1 };
  }

  if (
    record.match?.phase === 'awaiting_prompt' &&
    record.match.pendingPrompt !== null &&
    !isActiveSeatBot(record) &&
    record.promptDeadlineMs !== null &&
    record.promptDeadlineMs <= nowMs
  ) {
    const resolved = executeResolvePrompt(
      record,
      record.match.pendingPrompt.actorPlayerId,
      { promptId: record.match.pendingPrompt.id, outcome: 'timed_out' },
      { allowSystemOutcomes: true }
    );
    if (resolved.ok) {
      record = applyPostMatchTimers(resolved.record, nowMs);
      messages.push({
        type: 'game_events',
        seq: record.seq,
        events: resolved.events,
        match: sanitizeMatchForClient(resolved.match),
        room: toRoomSnapshot(record),
      });
      return { kind: 'updated', record, messages };
    }
  }

  if (isActiveSeatBot(record)) {
    const stepDue = record.cpuStepAtMs === null || record.cpuStepAtMs <= nowMs;
    if (stepDue) {
      const stepped = executeCpuTakeoverStep(record, entropySeed);
      if (stepped !== null) {
        record = applyPostMatchTimers(stepped.record, nowMs);
        messages.push({
          type: 'game_events',
          seq: record.seq,
          events: stepped.events,
          match: sanitizeMatchForClient(stepped.match),
          room: toRoomSnapshot(record),
        });
      } else {
        record = { ...record, cpuStepAtMs: null };
      }
    }
  } else if (record.cpuStepAtMs !== null) {
    record = { ...record, cpuStepAtMs: null };
  }

  return { kind: 'updated', record, messages };
}
