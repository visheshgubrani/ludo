import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import type { PlayerState } from '@/engine';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export interface PodiumModalProps {
  readonly visible: boolean;
  readonly players: readonly PlayerState[];
  readonly rankings: readonly string[];
  readonly turnCount: number;
  readonly onPlayAgain?: () => void;
  readonly onBackToLobby: () => void;
}

const RANK_LABELS = ['1st', '2nd', '3rd', '4th'] as const;

export function PodiumModal({
  visible,
  players,
  rankings,
  turnCount,
  onPlayAgain,
  onBackToLobby,
}: PodiumModalProps) {
  const reducedMotion = useReducedMotion();
  const orderedPlayers = rankings
    .map((id) => players.find((player) => player.id === id))
    .filter((player): player is PlayerState => player !== undefined);
  const winner = orderedPlayers[0] ?? players[0];
  const winnerPalette = winner ? playerPalette[winner.color] : playerPalette.red;

  return (
    <Modal
      testID="podium-modal-overlay"
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onBackToLobby}
    >
      <View style={styles.backdrop} testID="podium-modal">
        <View style={[styles.card, shadows.board]}>
          <View
            style={[
              styles.banner,
              { backgroundColor: winnerPalette.soft, borderColor: winnerPalette.fill },
            ]}
          >
            <View style={[styles.winnerDot, { backgroundColor: winnerPalette.fill }]} />
            <Text role="heading" style={styles.title}>
              {winner ? `${winner.name} Wins!` : 'Match Finished'}
            </Text>
            <Text style={styles.turnsText}>Turns: {turnCount}</Text>
          </View>

          <View style={styles.rankings}>
            {orderedPlayers.map((player, index) => {
              const palette = playerPalette[player.color];
              const rankLabel = RANK_LABELS[index] ?? `#${index + 1}`;
              return (
                <View
                  key={player.id}
                  testID={`podium-rank-${index + 1}`}
                  style={[
                    styles.rankRow,
                    index === 0 && { borderColor: palette.fill, backgroundColor: palette.soft },
                  ]}
                >
                  <View style={[styles.rankBadge, { backgroundColor: palette.fill }]}>
                    <Text style={styles.rankBadgeText}>{rankLabel}</Text>
                  </View>
                  <Text style={styles.playerName} numberOfLines={1}>
                    {player.name}
                  </Text>
                  <Text style={styles.playerKind}>
                    {player.kind === 'cpu' ? 'CPU' : 'Human'}
                  </Text>
                </View>
              );
            })}
          </View>

          <View style={styles.actions}>
            {onPlayAgain ? (
              <Pressable
                role="button"
                aria-label="Play Again"
                onPress={onPlayAgain}
                style={({ pressed }) => [
                  styles.primaryButton,
                  { backgroundColor: winnerPalette.fill, borderColor: winnerPalette.dark },
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.primaryButtonText}>Play Again</Text>
              </Pressable>
            ) : null}

            <Pressable
              role="button"
              aria-label="Back to Lobby"
              onPress={onBackToLobby}
              style={({ pressed }) => [
                styles.secondaryButton,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={styles.secondaryButtonText}>Back to Lobby</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(42, 33, 24, 0.56)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.boardFrameDark,
    padding: spacing.md + 4,
    gap: spacing.md,
  },
  banner: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 2,
    gap: spacing.xs,
  },
  winnerDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
  },
  turnsText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  rankings: {
    gap: spacing.xs + 2,
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    backgroundColor: colors.hudSurface,
  },
  rankBadge: {
    minWidth: 38,
    paddingHorizontal: spacing.xs + 2,
    paddingVertical: 3,
    borderRadius: radii.pill,
    alignItems: 'center',
  },
  rankBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.white,
  },
  playerName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  playerKind: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  actions: {
    gap: spacing.sm,
  },
  primaryButton: {
    minHeight: 48,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.white,
  },
  secondaryButton: {
    minHeight: 48,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.hudSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
});
