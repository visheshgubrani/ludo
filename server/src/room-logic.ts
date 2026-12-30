import {
  TRUTH_OR_DARE_PLAYER_OUTCOMES,
  TRUTH_OR_DARE_VARIANT_ID,
  applyMove,
  chooseCpuMove,
  createMatch,
  getDefaultSeatColors,
  getVariantRules,
  resolvePrompt,
  rollDice,
  type EngineErrorCode,
  type GameEvent,
  type JsonObject,
  type MatchState,
  type PacingMode,
  type PlayerColor,
  type VariantRules,
} from '../../src/engine';
import {
  CPU_TAKEOVER_STEP_MS,
  IDLE_ROOM_TTL_MS,
  PROMPT_TIMEOUT_MS,
  type RoomSeat,
  type RoomSnapshot,
  type RoomStatus,
  type WsErrorCode,
} from '../../src/protocol';

export interface StoredSeat extends RoomSeat {
  readonly tokenHash: string;
}

export interface RoomRecord {
  readonly code: string;
  readonly status: RoomStatus;
  readonly maxPlayers: 2 | 3 | 4;
  readonly variantId: string;
  readonly pacingMode: PacingMode;
  readonly hostPlayerId: string;
  readonly seq: number;
  readonly match: MatchState | null;
  readonly seats: readonly StoredSeat[];
  readonly expiresAtMs: number | null;
  readonly cpuStepAtMs: number | null;
  readonly promptDeadlineMs: number | null;
}

const LOBBY_COLORS: readonly PlayerColor[] = ['red', 'green', 'yellow', 'blue'];
const PLAYER_OUTCOMES_SET = new Set<string>(TRUTH_OR_DARE_PLAYER_OUTCOMES);

export function toRoomSnapshot(record: RoomRecord): RoomSnapshot {
  return {
    code: record.code,
    status: record.status,
    maxPlayers: record.maxPlayers,
    variantId: record.variantId,
    pacingMode: record.pacingMode,
    hostPlayerId: record.hostPlayerId,
    seq: record.seq,
    promptDeadlineMs: record.promptDeadlineMs,
    seats: record.seats.map(({ tokenHash: _tokenHash, ...seat }) => seat),
  };
}

function pickAvailableLobbyColor(seats: readonly StoredSeat[]): PlayerColor {
  const taken = new Set(seats.map((seat) => seat.color));
  return LOBBY_COLORS.find((color) => !taken.has(color)) ?? 'red';
}

export type RoomLogicResult<T> =
  | ({ readonly ok: true } & T)
  | { readonly ok: false; readonly error: WsErrorCode; readonly engineError?: EngineErrorCode };

export function createRoomRecord(input: {
  code: string;
  hostPlayerId: string;
  hostName: string;
  hostTokenHash: string;
  maxPlayers: 2 | 3 | 4;
  variantId: string;
  pacingMode?: PacingMode;
  nowMs: number;
}): RoomLogicResult<{ record: RoomRecord }> {
  if (getVariantRules(input.variantId) === null) {
    return { ok: false, error: 'UNSUPPORTED_VARIANT' };
  }

  return {
    ok: true,
    record: {
      code: input.code,
      status: 'lobby',
      maxPlayers: input.maxPlayers,
      variantId: input.variantId,
      pacingMode: input.pacingMode ?? 'classic',
      hostPlayerId: input.hostPlayerId,
      seq: 1,
      match: null,
      seats: [
        {
          playerId: input.hostPlayerId,
          name: input.hostName,
          color: 'red',
          isHost: true,
          ready: true,
          connected: false,
          botTakeover: false,
          graceDeadlineMs: null,
          tokenHash: input.hostTokenHash,
        },
      ],
      expiresAtMs: input.nowMs + IDLE_ROOM_TTL_MS,
      cpuStepAtMs: null,
      promptDeadlineMs: null,
    },
  };
}

export function joinRoomRecord(
  record: RoomRecord,
  input: { playerId: string; name: string; tokenHash: string; nowMs: number }
): { ok: true; record: RoomRecord } | { ok: false; error: 'ROOM_FULL' | 'MATCH_ALREADY_STARTED' } {
  if (record.status !== 'lobby') {
    return { ok: false, error: 'MATCH_ALREADY_STARTED' };
  }
  if (record.seats.length >= record.maxPlayers) {
    return { ok: false, error: 'ROOM_FULL' };
  }

  const nextSeat: StoredSeat = {
    playerId: input.playerId,
    name: input.name,
    color: pickAvailableLobbyColor(record.seats),
    isHost: false,
    ready: false,
    connected: false,
    botTakeover: false,
    graceDeadlineMs: null,
    tokenHash: input.tokenHash,
  };

  return {
    ok: true,
    record: {
      ...record,
      seq: record.seq + 1,
      seats: [...record.seats, nextSeat],
      expiresAtMs: input.nowMs + IDLE_ROOM_TTL_MS,
    },
  };
}

export function setSeatReady(
  record: RoomRecord,
  playerId: string,
  ready: boolean
): RoomLogicResult<{ record: RoomRecord }> {
  if (record.status !== 'lobby') {
    return { ok: false, error: 'INVALID_ROOM_STATUS' };
  }
  const idx = record.seats.findIndex((seat) => seat.playerId === playerId);
  if (idx === -1) {
    return { ok: false, error: 'ROOM_NOT_FOUND' };
  }

  const seat = record.seats[idx];
  const nextReady = seat.isHost ? true : ready;
  const seats = record.seats.map((entry, i) =>
    i === idx ? { ...entry, ready: nextReady } : entry
  );
  return { ok: true, record: { ...record, seq: record.seq + 1, seats } };
}

export function leaveRoomSeat(
  record: RoomRecord,
  playerId: string
): RoomLogicResult<{ deleted: boolean; record: RoomRecord | null }> {
  if (record.status !== 'lobby') {
    return { ok: false, error: 'INVALID_ROOM_STATUS' };
  }
  const remaining = record.seats.filter((seat) => seat.playerId !== playerId);
  if (remaining.length === record.seats.length) {
    return { ok: false, error: 'ROOM_NOT_FOUND' };
  }
  if (remaining.length === 0) {
    return { ok: true, deleted: true, record: null };
  }

  const needHostPromotion = record.hostPlayerId === playerId;
  const nextHostId = needHostPromotion ? remaining[0].playerId : record.hostPlayerId;
  const seats = remaining.map((seat) =>
    seat.playerId === nextHostId ? { ...seat, isHost: true, ready: true } : { ...seat, isHost: false }
  );

  return {
    ok: true,
    deleted: false,
    record: {
      ...record,
      seq: record.seq + 1,
      hostPlayerId: nextHostId,
      seats,
    },
  };
}

export function startRoomMatch(
  record: RoomRecord,
  actorPlayerId: string,
  seed: number,
  _nowMs: number
): RoomLogicResult<{ record: RoomRecord; match: MatchState }> {
  if (record.status !== 'lobby') {
    return { ok: false, error: 'INVALID_ROOM_STATUS' };
  }
  if (record.hostPlayerId !== actorPlayerId) {
    return { ok: false, error: 'HOST_ONLY' };
  }
  if (record.seats.length < 2) {
    return { ok: false, error: 'NOT_ENOUGH_PLAYERS' };
  }
  if (record.seats.some((seat) => !seat.isHost && !seat.ready)) {
    return { ok: false, error: 'PLAYERS_NOT_READY' };
  }

  const seatCount = record.seats.length as 2 | 3 | 4;
  const colors = getDefaultSeatColors(seatCount);
  const seats = record.seats.map((seat, index) => ({
    ...seat,
    color: colors[index],
  }));

  const match = createMatch({
    seed,
    variantId: record.variantId,
    pacingMode: record.pacingMode,
    players: seats.map((seat) => ({
      id: seat.playerId,
      name: seat.name,
      color: seat.color,
      kind: 'human' as const,
    })),
  });

  return {
    ok: true,
    match,
    record: {
      ...record,
      status: 'playing',
      seq: record.seq + 1,
      match,
      seats,
      expiresAtMs: null,
      cpuStepAtMs: null,
      promptDeadlineMs: null,
    },
  };
}

function getActivePlayerId(match: MatchState): string {
  return match.players[match.currentPlayerIndex].id;
}

export function executeRollDice(
  record: RoomRecord,
  actorPlayerId: string,
  entropySeed: number
): RoomLogicResult<{ record: RoomRecord; match: MatchState; events: readonly GameEvent[] }> {
  if (record.status !== 'playing' || record.match === null) {
    return { ok: false, error: 'INVALID_ROOM_STATUS' };
  }
  if (getActivePlayerId(record.match) !== actorPlayerId) {
    return { ok: false, error: 'NOT_YOUR_TURN' };
  }

  // Mix fresh CSPRNG entropy before stepping the deterministic engine LCG.
  const seededMatch: MatchState = {
    ...record.match,
    rngState: (record.match.rngState ^ entropySeed) >>> 0,
  };
  const result = rollDice(seededMatch);
  if (!result.ok) {
    return { ok: false, error: 'ENGINE_ERROR', engineError: result.error };
  }

  return {
    ok: true,
    match: result.state,
    events: result.events,
    record: {
      ...record,
      seq: record.seq + 1,
      match: result.state,
    },
  };
}

export function executeApplyMove(
  record: RoomRecord,
  actorPlayerId: string,
  pawnId: string,
  variantOverride?: VariantRules
): RoomLogicResult<{ record: RoomRecord; match: MatchState; events: readonly GameEvent[] }> {
  if (record.status !== 'playing' || record.match === null) {
    return { ok: false, error: 'INVALID_ROOM_STATUS' };
  }
  if (getActivePlayerId(record.match) !== actorPlayerId) {
    return { ok: false, error: 'NOT_YOUR_TURN' };
  }

  const variant = variantOverride ?? getVariantRules(record.variantId);
  if (variant === null) {
    return { ok: false, error: 'UNSUPPORTED_VARIANT' };
  }

  const result = applyMove(record.match, pawnId, variant);
  if (!result.ok) {
    return { ok: false, error: 'ENGINE_ERROR', engineError: result.error };
  }

  const nextStatus: RoomStatus = result.state.phase === 'finished' ? 'finished' : 'playing';
  const nextSeats =
    nextStatus === 'finished'
      ? record.seats.map((seat) =>
          seat.graceDeadlineMs === null ? seat : { ...seat, graceDeadlineMs: null }
        )
      : record.seats;
  return {
    ok: true,
    match: result.state,
    events: result.events,
    record: {
      ...record,
      status: nextStatus,
      seq: record.seq + 1,
      match: result.state,
      seats: nextSeats,
    },
  };
}

export function executeResolvePrompt(
  record: RoomRecord,
  actorPlayerId: string,
  input: { promptId: string; outcome: string; data?: JsonObject },
  options?: { readonly allowSystemOutcomes?: boolean; readonly variantOverride?: VariantRules }
): RoomLogicResult<{ record: RoomRecord; match: MatchState; events: readonly GameEvent[] }> {
  if (record.status !== 'playing' || record.match === null) {
    return { ok: false, error: 'INVALID_ROOM_STATUS' };
  }
  const prompt = record.match.pendingPrompt;
  if (prompt === null) {
    return { ok: false, error: 'ENGINE_ERROR', engineError: 'NO_PENDING_PROMPT' };
  }
  if (prompt.actorPlayerId !== actorPlayerId) {
    return { ok: false, error: 'NOT_YOUR_TURN' };
  }
  if (
    !options?.allowSystemOutcomes &&
    record.variantId === TRUTH_OR_DARE_VARIANT_ID &&
    !PLAYER_OUTCOMES_SET.has(input.outcome)
  ) {
    return { ok: false, error: 'ENGINE_ERROR', engineError: 'INVALID_PROMPT_OUTCOME' };
  }

  const variant = options?.variantOverride ?? getVariantRules(record.variantId);
  if (variant === null) {
    return { ok: false, error: 'UNSUPPORTED_VARIANT' };
  }

  const result = resolvePrompt(
    record.match,
    {
      promptId: input.promptId,
      actorPlayerId,
      outcome: input.outcome,
      ...(input.data !== undefined ? { data: input.data } : {}),
    },
    variant
  );
  if (!result.ok) {
    return { ok: false, error: 'ENGINE_ERROR', engineError: result.error };
  }

  const nextStatus: RoomStatus = result.state.phase === 'finished' ? 'finished' : 'playing';
  const nextSeats =
    nextStatus === 'finished'
      ? record.seats.map((seat) =>
          seat.graceDeadlineMs === null ? seat : { ...seat, graceDeadlineMs: null }
        )
      : record.seats;
  return {
    ok: true,
    match: result.state,
    events: result.events,
    record: {
      ...record,
      status: nextStatus,
      seq: record.seq + 1,
      match: result.state,
      seats: nextSeats,
      promptDeadlineMs: null,
    },
  };
}

function getTurnActorId(match: MatchState): string {
  if (match.phase === 'awaiting_prompt' && match.pendingPrompt !== null) {
    return match.pendingPrompt.actorPlayerId;
  }
  return getActivePlayerId(match);
}

export function isActiveSeatBot(record: RoomRecord): boolean {
  if (record.status !== 'playing' || record.match === null) {
    return false;
  }
  const actorId = getTurnActorId(record.match);
  return record.seats.some((seat) => seat.playerId === actorId && seat.botTakeover);
}

export function applyPostMatchTimers(record: RoomRecord, nowMs: number): RoomRecord {
  if (record.status === 'finished') {
    return {
      ...record,
      expiresAtMs: nowMs + IDLE_ROOM_TTL_MS,
      cpuStepAtMs: null,
      promptDeadlineMs: null,
    };
  }
  if (record.match?.phase === 'awaiting_prompt') {
    return isActiveSeatBot(record)
      ? { ...record, promptDeadlineMs: null, cpuStepAtMs: nowMs + CPU_TAKEOVER_STEP_MS }
      : { ...record, promptDeadlineMs: nowMs + PROMPT_TIMEOUT_MS, cpuStepAtMs: null };
  }
  return {
    ...record,
    promptDeadlineMs: null,
    cpuStepAtMs: isActiveSeatBot(record) ? nowMs + CPU_TAKEOVER_STEP_MS : null,
  };
}

export function executeCpuTakeoverStep(
  record: RoomRecord,
  entropySeed: number,
  variantOverride?: VariantRules
): { record: RoomRecord; match: MatchState; events: readonly GameEvent[] } | null {
  if (record.status !== 'playing' || record.match === null || !isActiveSeatBot(record)) {
    return null;
  }

  if (record.match.phase === 'awaiting_prompt' && record.match.pendingPrompt !== null) {
    const resolved = executeResolvePrompt(
      record,
      record.match.pendingPrompt.actorPlayerId,
      { promptId: record.match.pendingPrompt.id, outcome: 'auto_skipped' },
      { allowSystemOutcomes: true, variantOverride }
    );
    return resolved.ok
      ? { record: resolved.record, match: resolved.match, events: resolved.events }
      : null;
  }

  const activeId = getActivePlayerId(record.match);
  if (record.match.phase === 'awaiting_roll') {
    const rolled = executeRollDice(record, activeId, entropySeed);
    return rolled.ok ? { record: rolled.record, match: rolled.match, events: rolled.events } : null;
  }
  if (record.match.phase === 'awaiting_move') {
    const pawnId = chooseCpuMove(record.match);
    if (pawnId === null) {
      return null;
    }
    const moved = executeApplyMove(record, activeId, pawnId, variantOverride);
    return moved.ok ? { record: moved.record, match: moved.match, events: moved.events } : null;
  }
  return null;
}
