import {
  FINISH_PROGRESS,
  HOME_COLUMN_START_PROGRESS,
  PAWNS_PER_PLAYER,
  PLAYER_COLORS,
  YARD_PROGRESS,
  getOuterTile,
} from './board';
import type {
  CreateMatchConfig,
  EngineResult,
  GameEvent,
  LegalMove,
  MatchState,
  PawnState,
  PlayerColor,
  PlayerState,
} from './types';

const UINT32_MOD = 0x100000000;
const VALID_COLORS = new Set<string>(PLAYER_COLORS);

function isValidUint32(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < UINT32_MOD;
}

function normalizePlayers(players: CreateMatchConfig['players']): PlayerState[] {
  if (!Array.isArray(players) || players.length < 2 || players.length > 4) {
    throw new RangeError('Match requires between 2 and 4 players.');
  }

  const seenIds = new Set<string>();
  const seenColors = new Set<PlayerColor>();

  return players.map((player) => {
    const id = typeof player.id === 'string' ? player.id.trim() : '';
    const name = typeof player.name === 'string' ? player.name.trim() : '';
    if (id.length === 0) {
      throw new RangeError('Player id must be a non-empty string.');
    }
    if (name.length === 0) {
      throw new RangeError('Player name must be a non-empty string.');
    }
    if (seenIds.has(id)) {
      throw new RangeError(`Duplicate player id: ${id}`);
    }
    if (!VALID_COLORS.has(player.color)) {
      throw new RangeError(`Invalid player color: ${String(player.color)}`);
    }
    if (seenColors.has(player.color)) {
      throw new RangeError(`Duplicate player color: ${player.color}`);
    }
    if (player.kind !== 'human' && player.kind !== 'cpu') {
      throw new RangeError(`Invalid player kind: ${String(player.kind)}`);
    }

    seenIds.add(id);
    seenColors.add(player.color);
    return { id, name, color: player.color, kind: player.kind };
  });
}

function createInitialPawns(players: readonly PlayerState[]): PawnState[] {
  const pawns: PawnState[] = [];
  for (const player of players) {
    for (let index = 0; index < PAWNS_PER_PLAYER; index += 1) {
      pawns.push({
        id: `${player.color}-${index}`,
        playerId: player.id,
        color: player.color,
        progress: YARD_PROGRESS,
      });
    }
  }
  return pawns;
}

export function createMatch(config: CreateMatchConfig): MatchState {
  if (!isValidUint32(config.seed)) {
    throw new RangeError('Seed must be an integer between 0 and 4294967295.');
  }

  const variantId = config.variantId === undefined ? 'classic' : config.variantId.trim();
  if (variantId.length === 0) {
    throw new RangeError('Variant id must be a non-empty string.');
  }

  const players = normalizePlayers(config.players);
  return {
    version: 1,
    seed: config.seed,
    rngState: config.seed,
    turnCount: 0,
    variantId,
    phase: 'awaiting_roll',
    players,
    pawns: createInitialPawns(players),
    currentPlayerIndex: 0,
    lastRoll: null,
    consecutiveSixes: 0,
    rankings: [],
    pendingPrompt: null,
    pendingTurn: null,
  };
}

/** Deterministic PRNG step (Numerical Recipes LCG) so rolls reproduce identically across devices and server. */
function nextRng(rngState: number): { value: number; nextState: number } {
  const nextState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
  return {
    value: nextState / UINT32_MOD,
    nextState,
  };
}

function findNextActivePlayerIndex(
  players: readonly PlayerState[],
  rankings: readonly string[],
  fromIndex: number
): number {
  const finished = new Set(rankings);
  for (let offset = 1; offset <= players.length; offset += 1) {
    const candidate = (fromIndex + offset) % players.length;
    if (!finished.has(players[candidate].id)) {
      return candidate;
    }
  }
  return fromIndex;
}

function computeLegalMovesForDie(
  state: MatchState,
  playerId: string,
  die: number
): LegalMove[] {
  const moves: LegalMove[] = [];
  for (const pawn of state.pawns) {
    if (pawn.playerId !== playerId || pawn.progress === FINISH_PROGRESS) {
      continue;
    }
    if (pawn.progress === YARD_PROGRESS) {
      if (die === 6) {
        moves.push({
          pawnId: pawn.id,
          fromProgress: YARD_PROGRESS,
          toProgress: 0,
          deploysFromYard: true,
          entersHomeColumn: false,
          finishesPawn: false,
          targetOuterTile: getOuterTile(pawn.color, 0),
        });
      }
      continue;
    }

    const toProgress = pawn.progress + die;
    if (toProgress > FINISH_PROGRESS) {
      continue;
    }
    moves.push({
      pawnId: pawn.id,
      fromProgress: pawn.progress,
      toProgress,
      deploysFromYard: false,
      entersHomeColumn:
        pawn.progress < HOME_COLUMN_START_PROGRESS &&
        toProgress >= HOME_COLUMN_START_PROGRESS &&
        toProgress < FINISH_PROGRESS,
      finishesPawn: toProgress === FINISH_PROGRESS,
      targetOuterTile: getOuterTile(pawn.color, toProgress),
    });
  }
  return moves;
}

export function getLegalMoves(state: MatchState): readonly LegalMove[] {
  if (state.phase !== 'awaiting_move' || state.lastRoll === null) {
    return [];
  }
  const currentPlayer = state.players[state.currentPlayerIndex];
  return computeLegalMovesForDie(state, currentPlayer.id, state.lastRoll);
}

export function rollDice(state: MatchState): EngineResult {
  if (state.phase === 'finished') {
    return { ok: false, error: 'MATCH_FINISHED', state };
  }
  if (state.phase !== 'awaiting_roll') {
    return { ok: false, error: 'INVALID_PHASE', state };
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  const { value, nextState: nextRngState } = nextRng(state.rngState);
  const die = Math.floor(value * 6) + 1;
  const nextConsecutiveSixes = die === 6 ? state.consecutiveSixes + 1 : 0;
  const rolledEvent: GameEvent = { type: 'dice_rolled', playerId: currentPlayer.id, value: die };

  if (nextConsecutiveSixes === 3) {
    const nextPlayerIndex = findNextActivePlayerIndex(
      state.players,
      state.rankings,
      state.currentPlayerIndex
    );
    const nextPlayer = state.players[nextPlayerIndex];
    return {
      ok: true,
      state: {
        ...state,
        rngState: nextRngState,
        turnCount: state.turnCount + 1,
        lastRoll: die,
        consecutiveSixes: 0,
        currentPlayerIndex: nextPlayerIndex,
        phase: 'awaiting_roll',
      },
      events: [
        rolledEvent,
        { type: 'turn_forfeited', playerId: currentPlayer.id, reason: 'triple_six' },
        { type: 'turn_changed', previousPlayerId: currentPlayer.id, nextPlayerId: nextPlayer.id },
      ],
    };
  }

  const legalMoves = computeLegalMovesForDie(state, currentPlayer.id, die);
  if (legalMoves.length === 0) {
    const nextPlayerIndex = findNextActivePlayerIndex(
      state.players,
      state.rankings,
      state.currentPlayerIndex
    );
    const nextPlayer = state.players[nextPlayerIndex];
    return {
      ok: true,
      state: {
        ...state,
        rngState: nextRngState,
        turnCount: state.turnCount + 1,
        lastRoll: die,
        consecutiveSixes: 0,
        currentPlayerIndex: nextPlayerIndex,
        phase: 'awaiting_roll',
      },
      events: [
        rolledEvent,
        { type: 'turn_skipped', playerId: currentPlayer.id, reason: 'no_legal_moves' },
        { type: 'turn_changed', previousPlayerId: currentPlayer.id, nextPlayerId: nextPlayer.id },
      ],
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      rngState: nextRngState,
      turnCount: state.turnCount + 1,
      lastRoll: die,
      consecutiveSixes: nextConsecutiveSixes,
      phase: 'awaiting_move',
    },
    events: [rolledEvent],
  };
}
