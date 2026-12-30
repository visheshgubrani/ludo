import { FINISH_PROGRESS, PAWNS_PER_PLAYER, PLAYER_COLORS, YARD_PROGRESS } from './board';
import { getLegalMoves } from './game';
import type { BonusRollReason, MatchPhase, MatchState, PlayerColor } from './types';

const UINT32_MOD = 0x100000000;
const VALID_COLORS = new Set<string>(PLAYER_COLORS);
const VALID_PHASES = new Set<MatchPhase>([
  'awaiting_roll',
  'awaiting_move',
  'awaiting_prompt',
  'finished',
]);
const VALID_BONUS_REASONS = new Set<BonusRollReason>(['rolled_six', 'capture', 'pawn_finished']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyTrimmedString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isUint32(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < UINT32_MOD;
}

function isPlainJsonValue(value: unknown): boolean {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return true;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (Array.isArray(value)) {
    return value.every(isPlainJsonValue);
  }
  if (isRecord(value)) {
    return Object.values(value).every(isPlainJsonValue);
  }
  return false;
}

function validatePlayers(value: unknown): Map<string, PlayerColor> | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > 4) {
    return null;
  }
  const byId = new Map<string, PlayerColor>();
  const usedColors = new Set<PlayerColor>();

  for (const entry of value) {
    if (!isRecord(entry)) {
      return null;
    }
    const { id, name, color, kind } = entry;
    if (!isNonEmptyTrimmedString(id) || !isNonEmptyTrimmedString(name)) {
      return null;
    }
    if (typeof color !== 'string' || !VALID_COLORS.has(color)) {
      return null;
    }
    if (kind !== 'human' && kind !== 'cpu') {
      return null;
    }
    const typedColor = color as PlayerColor;
    if (byId.has(id) || usedColors.has(typedColor)) {
      return null;
    }
    byId.set(id, typedColor);
    usedColors.add(typedColor);
  }
  return byId;
}

function validatePawns(
  value: unknown,
  playerColors: Map<string, PlayerColor>
): Set<string> | null {
  if (!Array.isArray(value) || value.length !== playerColors.size * PAWNS_PER_PLAYER) {
    return null;
  }
  const seenPawnIds = new Set<string>();
  const counts = new Map<string, number>();
  const finishedCounts = new Map<string, number>();

  for (const entry of value) {
    if (!isRecord(entry)) {
      return null;
    }
    const { id, playerId, color, progress } = entry;
    if (!isNonEmptyTrimmedString(id) || seenPawnIds.has(id)) {
      return null;
    }
    if (typeof playerId !== 'string' || !playerColors.has(playerId)) {
      return null;
    }
    if (color !== playerColors.get(playerId)) {
      return null;
    }
    if (
      !Number.isInteger(progress) ||
      (progress as number) < YARD_PROGRESS ||
      (progress as number) > FINISH_PROGRESS
    ) {
      return null;
    }
    seenPawnIds.add(id);
    counts.set(playerId, (counts.get(playerId) ?? 0) + 1);
    if (progress === FINISH_PROGRESS) {
      finishedCounts.set(playerId, (finishedCounts.get(playerId) ?? 0) + 1);
    }
  }

  const finishedPlayers = new Set<string>();
  for (const playerId of playerColors.keys()) {
    if (counts.get(playerId) !== PAWNS_PER_PLAYER) {
      return null;
    }
    if (finishedCounts.get(playerId) === PAWNS_PER_PLAYER) {
      finishedPlayers.add(playerId);
    }
  }
  return finishedPlayers;
}

function validateRankings(
  value: unknown,
  expectsFullRankings: boolean,
  playerColors: Map<string, PlayerColor>,
  finishedPlayers: Set<string>
): Set<string> | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id !== 'string' || !playerColors.has(id) || seen.has(id)) {
      return null;
    }
    seen.add(id);
  }
  if (expectsFullRankings) {
    if (seen.size !== playerColors.size || finishedPlayers.size !== playerColors.size - 1) {
      return null;
    }
    const lastId = value[value.length - 1] as string;
    if (finishedPlayers.has(lastId)) {
      return null;
    }
    return seen;
  }
  if (seen.size >= playerColors.size || seen.size !== finishedPlayers.size) {
    return null;
  }
  for (const id of seen) {
    if (!finishedPlayers.has(id)) {
      return null;
    }
  }
  return seen;
}

function isValidPendingPrompt(value: unknown, playerColors: Map<string, PlayerColor>): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const { id, type, actorPlayerId, targetPlayerId, payload } = value;
  if (!isNonEmptyTrimmedString(id) || !isNonEmptyTrimmedString(type)) {
    return false;
  }
  if (typeof actorPlayerId !== 'string' || !playerColors.has(actorPlayerId)) {
    return false;
  }
  if (
    targetPlayerId !== null &&
    (typeof targetPlayerId !== 'string' || !playerColors.has(targetPlayerId))
  ) {
    return false;
  }
  return isRecord(payload) && isPlainJsonValue(payload);
}

function isValidPendingTurn(
  value: unknown,
  players: readonly Record<string, unknown>[],
  rankings: Set<string>,
  currentPlayerIndex: number
): boolean {
  if (!isRecord(value)) {
    return false;
  }
  const { nextPlayerIndex, nextPhase, consecutiveSixes, bonusRollReason } = value;
  const validIndex =
    Number.isInteger(nextPlayerIndex) &&
    (nextPlayerIndex as number) >= 0 &&
    (nextPlayerIndex as number) < players.length;
  const validNextPhase = nextPhase === 'awaiting_roll' || nextPhase === 'finished';
  const validSixes =
    Number.isInteger(consecutiveSixes) &&
    (consecutiveSixes as number) >= 0 &&
    (consecutiveSixes as number) <= 2;
  const validBonus =
    bonusRollReason === null ||
    (typeof bonusRollReason === 'string' &&
      VALID_BONUS_REASONS.has(bonusRollReason as BonusRollReason));
  if (!validIndex || !validNextPhase || !validSixes || !validBonus) {
    return false;
  }
  if (nextPhase === 'finished') {
    return rankings.size === players.length && bonusRollReason === null;
  }
  const nextPlayerId = players[nextPlayerIndex as number].id as string;
  if (rankings.has(nextPlayerId)) {
    return false;
  }
  if (bonusRollReason !== null && nextPlayerIndex !== currentPlayerIndex) {
    return false;
  }
  return true;
}

function isNonNegativeInt(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

function isValidOptionalDrought(value: unknown, playerColors: Map<string, PlayerColor>): boolean {
  if (value === undefined) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  for (const [id, count] of Object.entries(value)) {
    if (!playerColors.has(id) || !isNonNegativeInt(count)) {
      return false;
    }
  }
  return true;
}

function isValidOptionalStats(value: unknown, playerColors: Map<string, PlayerColor>): boolean {
  if (value === undefined) {
    return true;
  }
  if (!isRecord(value)) {
    return false;
  }
  for (const [id, entry] of Object.entries(value)) {
    if (!playerColors.has(id) || !isRecord(entry)) {
      return false;
    }
    if (
      !isNonNegativeInt(entry.rolls) ||
      !isNonNegativeInt(entry.sixes) ||
      !isNonNegativeInt(entry.captures) ||
      !isNonNegativeInt(entry.timesCaptured) ||
      !isNonNegativeInt(entry.pawnsFinished)
    ) {
      return false;
    }
  }
  return true;
}

export function isMatchState(value: unknown): value is MatchState {
  if (!isRecord(value)) {
    return false;
  }
  if (
    value.version !== 1 ||
    !isUint32(value.seed) ||
    !isUint32(value.rngState) ||
    !Number.isInteger(value.turnCount) ||
    (value.turnCount as number) < 0 ||
    !isNonEmptyTrimmedString(value.variantId) ||
    (value.pacingMode !== undefined &&
      value.pacingMode !== 'balanced' &&
      value.pacingMode !== 'classic') ||
    typeof value.phase !== 'string' ||
    !VALID_PHASES.has(value.phase as MatchPhase)
  ) {
    return false;
  }

  const phase = value.phase as MatchPhase;
  const playerColors = validatePlayers(value.players);
  if (playerColors === null) {
    return false;
  }
  if (
    !isValidOptionalDrought(value.droughtByPlayer, playerColors) ||
    !isValidOptionalStats(value.statsByPlayer, playerColors)
  ) {
    return false;
  }
  const finishedPlayers = validatePawns(value.pawns, playerColors);
  if (finishedPlayers === null) {
    return false;
  }

  const isFinishPending =
    phase === 'awaiting_prompt' &&
    isRecord(value.pendingTurn) &&
    value.pendingTurn.nextPhase === 'finished';
  const rankings = validateRankings(
    value.rankings,
    phase === 'finished' || isFinishPending,
    playerColors,
    finishedPlayers
  );
  if (rankings === null) {
    return false;
  }

  const players = value.players as Record<string, unknown>[];
  const currentIndex = value.currentPlayerIndex;
  if (
    !Number.isInteger(currentIndex) ||
    (currentIndex as number) < 0 ||
    (currentIndex as number) >= playerColors.size
  ) {
    return false;
  }
  if (
    (phase === 'awaiting_roll' || phase === 'awaiting_move') &&
    rankings.has(players[currentIndex as number].id as string)
  ) {
    return false;
  }

  const validRoll =
    value.lastRoll === null ||
    (Number.isInteger(value.lastRoll) &&
      (value.lastRoll as number) >= 1 &&
      (value.lastRoll as number) <= 6);
  if (!validRoll || (phase === 'awaiting_move' && value.lastRoll === null)) {
    return false;
  }

  if (
    !Number.isInteger(value.consecutiveSixes) ||
    (value.consecutiveSixes as number) < 0 ||
    (value.consecutiveSixes as number) > 2
  ) {
    return false;
  }

  if (phase === 'awaiting_prompt') {
    return (
      isValidPendingPrompt(value.pendingPrompt, playerColors) &&
      isValidPendingTurn(value.pendingTurn, players, rankings, currentIndex as number)
    );
  }
  if (value.pendingPrompt !== null || value.pendingTurn !== null) {
    return false;
  }
  if (phase === 'awaiting_move') {
    return getLegalMoves(value as unknown as MatchState).length > 0;
  }
  return true;
}
