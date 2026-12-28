import { OUTER_TRACK_MAX_PROGRESS, TRACK_LENGTH, getOuterTile, isSafeTile } from './board';
import { getLegalMoves } from './game';
import type { LegalMove, MatchState, PlayerColor } from './types';

function countThreateningOpponents(
  state: MatchState,
  playerId: string,
  outerTile: number | null
): number {
  if (outerTile === null || isSafeTile(outerTile)) {
    return 0;
  }

  let threats = 0;
  for (const pawn of state.pawns) {
    if (pawn.playerId === playerId) {
      continue;
    }
    const opponentTile = getOuterTile(pawn.color, pawn.progress);
    if (opponentTile === null) {
      continue;
    }
    const distance = (outerTile - opponentTile + TRACK_LENGTH) % TRACK_LENGTH;
    if (distance >= 1 && distance <= 6 && pawn.progress + distance <= OUTER_TRACK_MAX_PROGRESS) {
      threats += 1;
    }
  }
  return threats;
}

function scoreCapture(state: MatchState, playerId: string, move: LegalMove): number {
  if (move.targetOuterTile === null || isSafeTile(move.targetOuterTile)) {
    return 0;
  }

  let capturedCount = 0;
  let maxCapturedProgress = -1;
  for (const pawn of state.pawns) {
    if (pawn.playerId === playerId) {
      continue;
    }
    if (getOuterTile(pawn.color, pawn.progress) === move.targetOuterTile) {
      capturedCount += 1;
      if (pawn.progress > maxCapturedProgress) {
        maxCapturedProgress = pawn.progress;
      }
    }
  }

  if (capturedCount === 0) {
    return 0;
  }
  return 700 + maxCapturedProgress * 4 + (capturedCount - 1) * 100;
}

function scoreMove(
  state: MatchState,
  playerId: string,
  playerColor: PlayerColor,
  move: LegalMove
): number {
  let score = move.toProgress * 2;

  if (move.finishesPawn) {
    score += 1000;
  }
  score += scoreCapture(state, playerId, move);

  if (move.entersHomeColumn) {
    score += 450;
  }
  if (move.deploysFromYard) {
    score += 350;
  }

  const fromTile = getOuterTile(playerColor, move.fromProgress);
  const currentThreats = countThreateningOpponents(state, playerId, fromTile);
  const destThreats = countThreateningOpponents(state, playerId, move.targetOuterTile);

  if (move.targetOuterTile !== null && isSafeTile(move.targetOuterTile) && !move.deploysFromYard) {
    score += 180;
  }

  if (currentThreats > 0 && destThreats === 0) {
    score += 220 + move.fromProgress * 2;
  }

  if (destThreats > 0) {
    score -= 140 * destThreats;
    if (fromTile !== null && isSafeTile(fromTile)) {
      score -= 80;
    }
  }

  return score;
}

/**
 * Picks a deterministic legal pawn move for the active CPU player.
 * Returns null when the match is not awaiting a move or no moves are legal.
 */
export function chooseCpuMove(state: MatchState): string | null {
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

  const activePlayer = state.players[state.currentPlayerIndex];
  let bestMove = moves[0];
  let bestScore = scoreMove(state, activePlayer.id, activePlayer.color, bestMove);

  for (let i = 1; i < moves.length; i += 1) {
    const candidate = moves[i];
    const candidateScore = scoreMove(state, activePlayer.id, activePlayer.color, candidate);
    if (
      candidateScore > bestScore ||
      (candidateScore === bestScore && candidate.fromProgress > bestMove.fromProgress) ||
      (candidateScore === bestScore &&
        candidate.fromProgress === bestMove.fromProgress &&
        candidate.pawnId < bestMove.pawnId)
    ) {
      bestMove = candidate;
      bestScore = candidateScore;
    }
  }

  return bestMove.pawnId;
}
