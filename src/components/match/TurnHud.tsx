import { StyleSheet, Text, View } from 'react-native';

import {
  FINISH_PROGRESS,
  PAWNS_PER_PLAYER,
  type MatchPhase,
  type PawnState,
  type PlayerState,
} from '@/engine';
import { colors, playerPalette, radii, spacing } from '@/theme/tokens';

export interface OnlineSeatPresence {
  readonly isLocal?: boolean;
  readonly connected: boolean;
  readonly botTakeover: boolean;
}

export interface TurnHudProps {
  readonly players: readonly PlayerState[];
  readonly pawns: readonly PawnState[];
  readonly currentPlayerIndex: number;
  readonly rankings: readonly string[];
  readonly phase: MatchPhase;
  readonly onlineSeats?: Readonly<Record<string, OnlineSeatPresence>>;
}

const RANK_LABELS = ['1st', '2nd', '3rd', '4th'] as const;

export function TurnHud({
  players,
  pawns,
  currentPlayerIndex,
  rankings,
  phase,
  onlineSeats,
}: TurnHudProps) {
  const finishedByPlayer = new Map<string, number>();
  for (const pawn of pawns) {
    if (pawn.progress === FINISH_PROGRESS) {
      finishedByPlayer.set(pawn.playerId, (finishedByPlayer.get(pawn.playerId) ?? 0) + 1);
    }
  }

  return (
    <View style={styles.row} testID="turn-hud">
      {players.map((player, index) => {
        const palette = playerPalette[player.color];
        const isActive = phase !== 'finished' && index === currentPlayerIndex;
        const rankIndex = rankings.indexOf(player.id);
        const rankLabel = rankIndex >= 0 ? (RANK_LABELS[rankIndex] ?? `#${rankIndex + 1}`) : null;
        const finishedCount = finishedByPlayer.get(player.id) ?? 0;

        return (
          <View
            key={player.id}
            testID={`hud-player-${player.id}`}
            accessibilityState={{ selected: isActive }}
            style={[
              styles.chip,
              {
                borderColor: isActive ? palette.fill : colors.tabletopEdge,
                backgroundColor: isActive ? palette.soft : colors.boardSurface,
              },
              isActive && styles.chipActive,
            ]}
          >
            <View style={styles.topLine}>
              <View style={[styles.colorDot, { backgroundColor: palette.fill }]} />
              <Text style={styles.name} numberOfLines={1}>
                {player.name}
              </Text>
            </View>
            <View style={styles.metaLine}>
              <Text style={styles.progress}>
                {finishedCount}/{PAWNS_PER_PLAYER}
              </Text>
              {rankLabel !== null ? (
                <View style={[styles.badge, { backgroundColor: palette.fill }]}>
                  <Text style={styles.badgeText}>{rankLabel}</Text>
                </View>
              ) : (() => {
                const presence = onlineSeats?.[player.id];
                const tag = presence?.botTakeover
                  ? 'Bot'
                  : presence && !presence.connected
                    ? 'Offline'
                    : presence?.isLocal
                      ? 'You'
                      : player.kind === 'cpu'
                        ? 'CPU'
                        : null;
                if (tag === null) {
                  return null;
                }
                return (
                  <View style={styles.cpuBadge}>
                    <Text style={styles.cpuBadgeText}>{tag}</Text>
                  </View>
                );
              })()}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    gap: spacing.xs + 2,
  },
  chip: {
    flex: 1,
    minWidth: 0,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 2,
    gap: 2,
  },
  chipActive: {
    borderBottomWidth: 3.5,
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  colorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    flexShrink: 0,
  },
  name: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  progress: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  badge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.pill,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.white,
  },
  cpuBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1,
    borderColor: colors.tabletopEdge,
  },
  cpuBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.inkMuted,
  },
});
