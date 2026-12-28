import { PAWNS_PER_PLAYER, PLAYER_COLORS, YARD_PROGRESS } from './board';
import type { CreateMatchConfig, MatchState, PawnState, PlayerColor, PlayerState } from './types';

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
