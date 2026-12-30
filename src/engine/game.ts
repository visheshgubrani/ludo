import {
  FINISH_PROGRESS,
  HOME_COLUMN_START_PROGRESS,
  PAWNS_PER_PLAYER,
  PLAYER_COLORS,
  YARD_PROGRESS,
  getOuterTile,
  isSafeTile,
} from './board';
import type {
  BonusRollReason,
  CreateMatchConfig,
  EngineResult,
  GameEvent,
  LegalMove,
  MatchState,
  PacingMode,
  PawnState,
  PendingTurn,
  PlayerColor,
  PlayerMatchStats,
  PlayerState,
  PromptResolution,
  VariantRules,
} from './types';
import { classicVariant } from './variant';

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

const EMPTY_PLAYER_STATS: PlayerMatchStats = {
  rolls: 0,
  sixes: 0,
  captures: 0,
  timesCaptured: 0,
  pawnsFinished: 0,
};

function createInitialPawns(players: readonly PlayerState[], pacingMode: PacingMode): PawnState[] {
  const pawns: PawnState[] = [];
  for (const player of players) {
    for (let index = 0; index < PAWNS_PER_PLAYER; index += 1) {
      pawns.push({
        id: `${player.color}-${index}`,
        playerId: player.id,
        color: player.color,
        progress: pacingMode === 'balanced' && index === 0 ? 0 : YARD_PROGRESS,
      });
    }
  }
  return pawns;
}

function createInitialDrought(players: readonly PlayerState[]): Record<string, number> {
  const drought: Record<string, number> = {};
  for (const player of players) {
    drought[player.id] = 0;
  }
  return drought;
}

function createInitialStats(players: readonly PlayerState[]): Record<string, PlayerMatchStats> {
  const stats: Record<string, PlayerMatchStats> = {};
  for (const player of players) {
    stats[player.id] = { ...EMPTY_PLAYER_STATS };
  }
  return stats;
}

function updatePlayerStats(
  state: MatchState,
  playerId: string,
  delta: Partial<PlayerMatchStats>
): Record<string, PlayerMatchStats> {
  const next: Record<string, PlayerMatchStats> = {};
  for (const player of state.players) {
    next[player.id] = state.statsByPlayer?.[player.id] ?? { ...EMPTY_PLAYER_STATS };
  }
  const current = next[playerId] ?? { ...EMPTY_PLAYER_STATS };
  next[playerId] = {
    rolls: current.rolls + (delta.rolls ?? 0),
    sixes: current.sixes + (delta.sixes ?? 0),
    captures: current.captures + (delta.captures ?? 0),
    timesCaptured: current.timesCaptured + (delta.timesCaptured ?? 0),
    pawnsFinished: current.pawnsFinished + (delta.pawnsFinished ?? 0),
  };
  return next;
}

function withDrought(
  state: MatchState,
  playerId: string,
  value: number
): Record<string, number> {
  const next: Record<string, number> = {};
  for (const player of state.players) {
    next[player.id] = state.droughtByPlayer?.[player.id] ?? 0;
  }
  next[playerId] = value;
  return next;
}

export function createMatch(config: CreateMatchConfig): MatchState {
  if (!isValidUint32(config.seed)) {
    throw new RangeError('Seed must be an integer between 0 and 4294967295.');
  }

  const variantId = config.variantId === undefined ? 'classic' : config.variantId.trim();
  if (variantId.length === 0) {
    throw new RangeError('Variant id must be a non-empty string.');
  }

  const pacingMode = config.pacingMode ?? 'classic';
  if (pacingMode !== 'balanced' && pacingMode !== 'classic') {
    throw new RangeError(`Invalid pacing mode: ${String(pacingMode)}`);
  }

  const players = normalizePlayers(config.players);
  return {
    version: 1,
    seed: config.seed,
    rngState: config.seed,
    turnCount: 0,
    variantId,
    pacingMode,
    droughtByPlayer: createInitialDrought(players),
    statsByPlayer: createInitialStats(players),
    phase: 'awaiting_roll',
    players,
    pawns: createInitialPawns(players, pacingMode),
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

/** Returns the sole distinct legal pawn when no meaningful choice exists, or null. */
export function getForcedMovePawnId(state: MatchState): string | null {
  if (state.phase !== 'awaiting_move') {
    return null;
  }
  const moves = getLegalMoves(state);
  if (moves.length === 0) {
    return null;
  }
  if (moves.length === 1) {
    return moves[0].pawnId;
  }
  if (moves.every((move) => move.deploysFromYard)) {
    return moves[0].pawnId;
  }
  if (moves.every((move) => move.fromProgress === moves[0].fromProgress)) {
    return moves[0].pawnId;
  }
  return null;
}

function rollDieWithPacing(
  state: MatchState,
  playerId: string
): { die: number; nextRngState: number } {
  const first = nextRng(state.rngState);
  let die = Math.floor(first.value * 6) + 1;
  let rngState = first.nextState;

  if ((state.pacingMode ?? 'classic') !== 'balanced' || state.consecutiveSixes !== 0) {
    return { die, nextRngState: rngState };
  }

  const drought = state.droughtByPlayer?.[playerId] ?? 0;
  const activePawns = state.pawns.filter(
    (pawn) => pawn.playerId === playerId && pawn.progress !== FINISH_PROGRESS
  );
  const allInYard =
    activePawns.length > 0 && activePawns.every((pawn) => pawn.progress === YARD_PROGRESS);

  // Yard-locked pity: total P(6) = 16.7% (d0), 25% (d1), 50% (d2), 100% (d3+).
  if (allInYard && drought >= 1) {
    if (drought >= 3) {
      return { die: 6, nextRngState: rngState };
    }
    if (die !== 6) {
      const boost = nextRng(rngState);
      rngState = boost.nextState;
      const boostChance = drought === 2 ? 0.4 : 0.1;
      if (boost.value < boostChance) {
        die = 6;
      }
    }
    return { die, nextRngState: rngState };
  }

  // Exact-finish / stall pity: never prefers captures, only picks uniformly among legal dice.
  if (!allInYard && drought >= 2 && computeLegalMovesForDie(state, playerId, die).length === 0) {
    const legalDice: number[] = [];
    for (let candidate = 1; candidate <= 6; candidate += 1) {
      if (computeLegalMovesForDie(state, playerId, candidate).length > 0) {
        legalDice.push(candidate);
      }
    }
    if (legalDice.length > 0) {
      let applyPity = drought >= 3;
      if (!applyPity) {
        const coin = nextRng(rngState);
        rngState = coin.nextState;
        applyPity = coin.value < 0.5;
      }
      if (applyPity) {
        const pick = nextRng(rngState);
        rngState = pick.nextState;
        die = legalDice[Math.floor(pick.value * legalDice.length)];
      }
    }
  }

  return { die, nextRngState: rngState };
}

export function rollDice(state: MatchState): EngineResult {
  if (state.phase === 'finished') {
    return { ok: false, error: 'MATCH_FINISHED', state };
  }
  if (state.phase !== 'awaiting_roll') {
    return { ok: false, error: 'INVALID_PHASE', state };
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  const { die, nextRngState } = rollDieWithPacing(state, currentPlayer.id);
  const currentDrought = state.droughtByPlayer?.[currentPlayer.id] ?? 0;
  const nextStats = updatePlayerStats(state, currentPlayer.id, {
    rolls: 1,
    sixes: die === 6 ? 1 : 0,
  });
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
        droughtByPlayer: withDrought(state, currentPlayer.id, 0),
        statsByPlayer: nextStats,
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
        droughtByPlayer: withDrought(state, currentPlayer.id, currentDrought + 1),
        statsByPlayer: nextStats,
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
      droughtByPlayer: withDrought(state, currentPlayer.id, 0),
      statsByPlayer: nextStats,
      lastRoll: die,
      consecutiveSixes: nextConsecutiveSixes,
      phase: 'awaiting_move',
    },
    events: [rolledEvent],
  };
}

function finalizeTurnTransition(
  state: MatchState,
  pendingTurn: PendingTurn,
  events: readonly GameEvent[]
): EngineResult {
  const previousPlayer = state.players[state.currentPlayerIndex];
  const nextState: MatchState = {
    ...state,
    phase: pendingTurn.nextPhase,
    currentPlayerIndex: pendingTurn.nextPlayerIndex,
    consecutiveSixes: pendingTurn.consecutiveSixes,
    pendingPrompt: null,
    pendingTurn: null,
  };

  if (pendingTurn.nextPhase === 'finished') {
    return {
      ok: true,
      state: nextState,
      events: [...events, { type: 'match_finished', rankings: nextState.rankings }],
    };
  }

  if (pendingTurn.bonusRollReason !== null) {
    return {
      ok: true,
      state: nextState,
      events: [
        ...events,
        {
          type: 'bonus_roll_granted',
          playerId: previousPlayer.id,
          reason: pendingTurn.bonusRollReason,
        },
      ],
    };
  }

  const nextPlayer = state.players[pendingTurn.nextPlayerIndex];
  return {
    ok: true,
    state: nextState,
    events: [
      ...events,
      { type: 'turn_changed', previousPlayerId: previousPlayer.id, nextPlayerId: nextPlayer.id },
    ],
  };
}

function applyCaptures(
  pawns: readonly PawnState[],
  attacker: PlayerState,
  move: LegalMove
): { pawns: PawnState[]; capturedEvents: GameEvent[] } {
  if (move.targetOuterTile === null || isSafeTile(move.targetOuterTile)) {
    return { pawns: [...pawns], capturedEvents: [] };
  }

  const targetTile = move.targetOuterTile;
  const capturedEvents: GameEvent[] = [];
  const nextPawns = pawns.map((pawn) => {
    if (pawn.playerId === attacker.id) {
      return pawn;
    }
    if (getOuterTile(pawn.color, pawn.progress) !== targetTile) {
      return pawn;
    }
    capturedEvents.push({
      type: 'pawn_captured',
      attackerPlayerId: attacker.id,
      attackerPawnId: move.pawnId,
      capturedPlayerId: pawn.playerId,
      capturedPawnId: pawn.id,
      tile: targetTile,
    });
    return { ...pawn, progress: YARD_PROGRESS };
  });

  return { pawns: nextPawns, capturedEvents };
}

function buildPendingTurn(
  state: MatchState,
  playerFinishedAll: boolean,
  hasCapture: boolean,
  move: LegalMove
): { rankings: readonly string[]; events: GameEvent[]; pendingTurn: PendingTurn } {
  const currentPlayer = state.players[state.currentPlayerIndex];
  const rankings = [...state.rankings];
  const events: GameEvent[] = [];

  if (playerFinishedAll) {
    rankings.push(currentPlayer.id);
    events.push({ type: 'player_finished', playerId: currentPlayer.id, rank: rankings.length });

    const remaining = state.players.filter((player) => !rankings.includes(player.id));
    if (remaining.length <= 1) {
      if (remaining.length === 1) {
        rankings.push(remaining[0].id);
      }
      return {
        rankings,
        events,
        pendingTurn: {
          nextPlayerIndex: state.currentPlayerIndex,
          nextPhase: 'finished',
          consecutiveSixes: 0,
          bonusRollReason: null,
        },
      };
    }

    return {
      rankings,
      events,
      pendingTurn: {
        nextPlayerIndex: findNextActivePlayerIndex(state.players, rankings, state.currentPlayerIndex),
        nextPhase: 'awaiting_roll',
        consecutiveSixes: 0,
        bonusRollReason: null,
      },
    };
  }

  let bonusRollReason: BonusRollReason | null = null;
  if (hasCapture) {
    bonusRollReason = 'capture';
  } else if (move.finishesPawn) {
    bonusRollReason = 'pawn_finished';
  } else if (state.lastRoll === 6) {
    bonusRollReason = 'rolled_six';
  }

  if (bonusRollReason !== null) {
    return {
      rankings,
      events,
      pendingTurn: {
        nextPlayerIndex: state.currentPlayerIndex,
        nextPhase: 'awaiting_roll',
        consecutiveSixes: state.consecutiveSixes,
        bonusRollReason,
      },
    };
  }

  return {
    rankings,
    events,
    pendingTurn: {
      nextPlayerIndex: findNextActivePlayerIndex(state.players, rankings, state.currentPlayerIndex),
      nextPhase: 'awaiting_roll',
      consecutiveSixes: 0,
      bonusRollReason: null,
    },
  };
}

export function applyMove(
  state: MatchState,
  pawnId: string,
  variant: VariantRules = classicVariant
): EngineResult {
  if (state.phase === 'finished') {
    return { ok: false, error: 'MATCH_FINISHED', state };
  }
  if (state.phase !== 'awaiting_move' || state.lastRoll === null) {
    return { ok: false, error: 'INVALID_PHASE', state };
  }

  if (!state.pawns.some((pawn) => pawn.id === pawnId)) {
    return { ok: false, error: 'UNKNOWN_PAWN', state };
  }

  const move = getLegalMoves(state).find((candidate) => candidate.pawnId === pawnId);
  if (!move) {
    return { ok: false, error: 'ILLEGAL_MOVE', state };
  }

  const currentPlayer = state.players[state.currentPlayerIndex];
  const movedPawns = state.pawns.map((pawn) =>
    pawn.id === pawnId ? { ...pawn, progress: move.toProgress } : pawn
  );
  const { pawns: postCapturePawns, capturedEvents } = applyCaptures(
    movedPawns,
    currentPlayer,
    move
  );

  const playerFinishedAll = postCapturePawns
    .filter((pawn) => pawn.playerId === currentPlayer.id)
    .every((pawn) => pawn.progress === FINISH_PROGRESS);

  const { rankings, events: rankingEvents, pendingTurn } = buildPendingTurn(
    state,
    playerFinishedAll,
    capturedEvents.length > 0,
    move
  );

  let nextStats = updatePlayerStats(state, currentPlayer.id, {
    captures: capturedEvents.length,
    pawnsFinished: move.finishesPawn ? 1 : 0,
  });
  for (const event of capturedEvents) {
    if (event.type === 'pawn_captured') {
      nextStats = updatePlayerStats({ ...state, statsByPlayer: nextStats }, event.capturedPlayerId, {
        timesCaptured: 1,
      });
    }
  }

  const postMoveState: MatchState = {
    ...state,
    pawns: postCapturePawns,
    rankings,
    statsByPlayer: nextStats,
  };
  const coreEvents: GameEvent[] = [
    {
      type: 'pawn_moved',
      playerId: currentPlayer.id,
      pawnId: move.pawnId,
      fromProgress: move.fromProgress,
      toProgress: move.toProgress,
    },
    ...capturedEvents,
    ...rankingEvents,
  ];

  const prompt = variant.afterMove ? variant.afterMove(postMoveState, coreEvents) : null;
  if (prompt !== null) {
    return {
      ok: true,
      state: {
        ...postMoveState,
        phase: 'awaiting_prompt',
        pendingPrompt: prompt,
        pendingTurn,
      },
      events: [...coreEvents, { type: 'prompt_opened', prompt }],
    };
  }

  return finalizeTurnTransition(postMoveState, pendingTurn, coreEvents);
}

export function resolvePrompt(
  state: MatchState,
  resolution: PromptResolution,
  variant: VariantRules = classicVariant
): EngineResult {
  if (state.phase === 'finished') {
    return { ok: false, error: 'MATCH_FINISHED', state };
  }
  if (state.phase !== 'awaiting_prompt') {
    return { ok: false, error: 'INVALID_PHASE', state };
  }
  if (state.pendingPrompt === null || state.pendingTurn === null) {
    return { ok: false, error: 'NO_PENDING_PROMPT', state };
  }
  if (resolution.promptId !== state.pendingPrompt.id) {
    return { ok: false, error: 'PROMPT_ID_MISMATCH', state };
  }
  if (resolution.actorPlayerId !== state.pendingPrompt.actorPlayerId) {
    return { ok: false, error: 'INVALID_PROMPT_ACTOR', state };
  }
  if (
    variant.validateResolution &&
    !variant.validateResolution(state.pendingPrompt, resolution)
  ) {
    return { ok: false, error: 'INVALID_PROMPT_OUTCOME', state };
  }

  const promptEvents: GameEvent[] = [
    {
      type: 'prompt_resolved',
      promptId: resolution.promptId,
      actorPlayerId: resolution.actorPlayerId,
      outcome: resolution.outcome,
    },
    ...(variant.onPromptResolved?.(state, state.pendingPrompt, resolution) ?? []),
  ];

  return finalizeTurnTransition(state, state.pendingTurn, promptEvents);
}
