import { useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { PlayerMatchStats, PlayerState } from '@/engine';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export interface PodiumModalProps {
  readonly visible: boolean;
  readonly players: readonly PlayerState[];
  readonly rankings: readonly string[];
  readonly turnCount: number;
  readonly localPlayerId?: string;
  readonly statsByPlayer?: Readonly<Record<string, PlayerMatchStats>>;
  readonly onPlayAgain?: () => void;
  readonly onBackToLobby: () => void;
}

const RANK_LABELS = ['1st', '2nd', '3rd', '4th'] as const;
const CONFETTI_PIECES = [
  { x: '8%', color: colors.red, delay: 0, dur: 1900 },
  { x: '20%', color: colors.crownGold, delay: 220, dur: 2200 },
  { x: '34%', color: colors.green, delay: 110, dur: 2050 },
  { x: '48%', color: colors.blue, delay: 340, dur: 2300 },
  { x: '62%', color: colors.crownGold, delay: 80, dur: 1950 },
  { x: '75%', color: colors.red, delay: 290, dur: 2150 },
  { x: '88%', color: colors.green, delay: 170, dur: 2250 },
  { x: '93%', color: colors.blue, delay: 420, dur: 2000 },
] as const;

function ConfettiPiece({
  x,
  color,
  delay,
  dur,
}: {
  readonly x: `${number}%`;
  readonly color: string;
  readonly delay: number;
  readonly dur: number;
}) {
  const drop = useSharedValue(-20);
  const spin = useSharedValue(0);

  useEffect(() => {
    drop.set(
      withDelay(
        delay,
        withRepeat(withTiming(560, { duration: dur, easing: Easing.linear }), -1, false)
      )
    );
    spin.set(
      withDelay(
        delay,
        withRepeat(withTiming(360, { duration: dur, easing: Easing.linear }), -1, false)
      )
    );
    return () => {
      cancelAnimation(drop);
      cancelAnimation(spin);
    };
  }, [delay, drop, dur, spin]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: drop.get() }, { rotate: `${spin.get()}deg` }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      style={[styles.confettiPiece, { left: x, backgroundColor: color }, animStyle]}
    />
  );
}

export function PodiumModal({
  visible,
  players,
  rankings,
  turnCount,
  localPlayerId,
  statsByPlayer,
  onPlayAgain,
  onBackToLobby,
}: PodiumModalProps) {
  const reducedMotion = useReducedMotion();
  const emblemScale = useSharedValue(0.7);

  const orderedPlayers = rankings
    .map((id) => players.find((player) => player.id === id))
    .filter((player): player is PlayerState => player !== undefined);
  const winner = orderedPlayers[0] ?? players[0];
  const winnerPalette = winner ? playerPalette[winner.color] : playerPalette.red;

  const humans = players.filter((player) => player.kind === 'human');
  const perspectiveId = localPlayerId ?? (humans.length === 1 ? humans[0].id : undefined);
  const perspectiveRank = perspectiveId ? rankings.indexOf(perspectiveId) : -1;
  const isPerspectiveMatch = perspectiveId !== undefined && perspectiveRank >= 0;
  const isVictory = !isPerspectiveMatch || perspectiveRank === 0;

  const titleText = isPerspectiveMatch
    ? isVictory
      ? 'Victory!'
      : `Defeat · ${RANK_LABELS[perspectiveRank] ?? `#${perspectiveRank + 1}`} Place`
    : winner
      ? `${winner.name} Wins!`
      : 'Match Finished';
  const subtitleText = isPerspectiveMatch
    ? isVictory
      ? `Turns: ${turnCount}`
      : `${winner?.name ?? 'Opponent'} took 1st · Turns: ${turnCount}`
    : `Turns: ${turnCount}`;

  let topCutter: { readonly name: string; readonly cuts: number } | null = null;
  if (statsByPlayer) {
    for (const player of players) {
      const cuts = statsByPlayer[player.id]?.captures ?? 0;
      if (cuts > 0 && (topCutter === null || cuts > topCutter.cuts)) {
        topCutter = { name: player.name, cuts };
      }
    }
  }

  useEffect(() => {
    if (!visible) {
      cancelAnimation(emblemScale);
      emblemScale.set(0.7);
      return;
    }
    if (reducedMotion) {
      cancelAnimation(emblemScale);
      emblemScale.set(1);
      return;
    }
    emblemScale.set(withSpring(1, { duration: 320, dampingRatio: 0.6 }));
    return () => {
      cancelAnimation(emblemScale);
    };
  }, [visible, reducedMotion, emblemScale]);

  const emblemStyle = useAnimatedStyle(() => ({
    transform: [{ scale: emblemScale.get() }],
  }));

  const emblemBg = isVictory
    ? colors.crownGold
    : perspectiveRank === 1
      ? '#C7CCD1'
      : '#CD8B5A';

  return (
    <Modal
      testID="podium-modal-overlay"
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={onBackToLobby}
    >
      <View style={styles.backdrop} testID="podium-modal">
        {visible && isVictory && !reducedMotion ? (
          <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="podium-confetti">
            {CONFETTI_PIECES.map((piece, idx) => (
              <ConfettiPiece key={idx} {...piece} />
            ))}
          </View>
        ) : null}

        <View style={[styles.card, shadows.board]}>
          <View
            style={[
              styles.banner,
              {
                backgroundColor: isVictory ? winnerPalette.soft : colors.hudSurface,
                borderColor: isVictory ? winnerPalette.fill : colors.boardFrameDark,
              },
            ]}
          >
            <Animated.View
              style={[styles.emblem, { backgroundColor: emblemBg }, emblemStyle]}
            >
              <Text style={styles.emblemText}>
                {isVictory ? '1st' : (RANK_LABELS[perspectiveRank] ?? 'End')}
              </Text>
            </Animated.View>
            <Text role="heading" style={styles.title}>
              {titleText}
            </Text>
            <Text style={styles.turnsText}>{subtitleText}</Text>
            {topCutter !== null ? (
              <View style={styles.highlightPill} testID="podium-highlight-pill">
                <Text style={styles.highlightText}>
                  Most Cuts: {topCutter.name} ({topCutter.cuts})
                </Text>
              </View>
            ) : null}
          </View>

          <View style={styles.rankings}>
            {orderedPlayers.map((player, index) => {
              const palette = playerPalette[player.color];
              const rankLabel = RANK_LABELS[index] ?? `#${index + 1}`;
              const stats = statsByPlayer?.[player.id];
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
                  <View style={styles.playerInfo}>
                    <Text style={styles.playerName} numberOfLines={1}>
                      {player.name}
                    </Text>
                    {stats ? (
                      <Text style={styles.playerStats}>
                        {stats.captures} cuts · {stats.sixes} sixes
                      </Text>
                    ) : null}
                  </View>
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
    backgroundColor: 'rgba(42, 33, 24, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    overflow: 'hidden',
  },
  confettiPiece: {
    position: 'absolute',
    top: -16,
    width: 9,
    height: 15,
    borderRadius: 2,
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
  emblem: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2.5,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emblemText: {
    fontSize: 15,
    fontWeight: '900',
    color: colors.ink,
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
    textAlign: 'center',
  },
  highlightPill: {
    marginTop: 2,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.boardSurface,
    borderWidth: 1,
    borderColor: colors.crownGoldDark,
  },
  highlightText: {
    fontSize: 11,
    fontWeight: '800',
    color: colors.ink,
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
  playerInfo: {
    flex: 1,
    minWidth: 0,
  },
  playerName: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  playerStats: {
    fontSize: 11,
    fontWeight: '600',
    color: colors.inkMuted,
    fontVariant: ['tabular-nums'],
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
