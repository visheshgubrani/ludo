import { StyleSheet, View } from 'react-native';

import type { TactileDieProps } from '@/components/dice/TactileDie';
import {
  FINISH_PROGRESS,
  type MatchPhase,
  type PawnState,
  type PlayerColor,
  type PlayerState,
} from '@/engine';
import { spacing } from '@/theme/tokens';

import { CornerPlayerPod } from './CornerPlayerPod';

export interface OnlineSeatPresence {
  readonly isLocal?: boolean;
  readonly connected: boolean;
  readonly botTakeover: boolean;
}

export type CornerDieProps = Omit<TactileDieProps, 'accentColor' | 'compact' | 'playerName'>;

export interface TurnHudProps {
  readonly players: readonly PlayerState[];
  readonly pawns: readonly PawnState[];
  readonly currentPlayerIndex: number;
  readonly rankings: readonly string[];
  readonly phase: MatchPhase;
  readonly onlineSeats?: Readonly<Record<string, OnlineSeatPresence>>;
}

export interface CornerPodRowProps extends TurnHudProps {
  readonly colors: readonly [PlayerColor, PlayerColor];
  readonly dieProps?: CornerDieProps;
}

const RANK_LABELS = ['1st', '2nd', '3rd', '4th'] as const;

function getFinishedCounts(pawns: readonly PawnState[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const pawn of pawns) {
    if (pawn.progress === FINISH_PROGRESS) {
      counts.set(pawn.playerId, (counts.get(pawn.playerId) ?? 0) + 1);
    }
  }
  return counts;
}

function resolveStatusTag(
  player: PlayerState,
  onlineSeats: Readonly<Record<string, OnlineSeatPresence>> | undefined
): string | null {
  const presence = onlineSeats?.[player.id];
  if (presence?.botTakeover) return 'Bot';
  if (presence && !presence.connected) return 'Offline';
  if (presence?.isLocal) return 'You';
  if (player.kind === 'cpu') return 'CPU';
  return null;
}

export function CornerPodRow({
  colors: pair,
  players,
  pawns,
  currentPlayerIndex,
  rankings,
  phase,
  onlineSeats,
  dieProps,
}: CornerPodRowProps) {
  const finishedByPlayer = getFinishedCounts(pawns);
  const activePlayer = phase !== 'finished' ? players[currentPlayerIndex] : undefined;

  return (
    <View style={styles.row}>
      {pair.map((color, slotIdx) => {
        const player = players.find((entry) => entry.color === color);
        if (!player) {
          return <View key={color} style={styles.spacer} />;
        }
        const rankIndex = rankings.indexOf(player.id);
        const rankLabel = rankIndex >= 0 ? (RANK_LABELS[rankIndex] ?? `#${rankIndex + 1}`) : null;
        return (
          <CornerPlayerPod
            key={player.id}
            player={player}
            finishedCount={finishedByPlayer.get(player.id) ?? 0}
            isActive={activePlayer?.id === player.id}
            rankLabel={rankLabel}
            statusTag={rankLabel === null ? resolveStatusTag(player, onlineSeats) : null}
            align={slotIdx === 1 ? 'right' : 'left'}
            dieProps={dieProps}
          />
        );
      })}
    </View>
  );
}

export function TurnHud({
  players,
  pawns,
  currentPlayerIndex,
  rankings,
  phase,
  onlineSeats,
}: TurnHudProps) {
  const finishedByPlayer = getFinishedCounts(pawns);

  return (
    <View style={styles.row} testID="turn-hud">
      {players.map((player, index) => {
        const isActive = phase !== 'finished' && index === currentPlayerIndex;
        const rankIndex = rankings.indexOf(player.id);
        const rankLabel = rankIndex >= 0 ? (RANK_LABELS[rankIndex] ?? `#${rankIndex + 1}`) : null;
        return (
          <CornerPlayerPod
            key={player.id}
            player={player}
            finishedCount={finishedByPlayer.get(player.id) ?? 0}
            isActive={isActive}
            rankLabel={rankLabel}
            statusTag={rankLabel === null ? resolveStatusTag(player, onlineSeats) : null}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: spacing.sm,
  },
  spacer: {
    flex: 1,
    minWidth: 0,
  },
});
