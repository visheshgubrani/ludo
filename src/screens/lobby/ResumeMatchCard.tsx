import { Pressable, StyleSheet, Text, View } from 'react-native';

import { type MatchState, getVariantMeta } from '@/engine';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export interface ResumeMatchCardProps {
  readonly match: MatchState;
  readonly onResume: () => void;
  readonly onDiscard: () => void;
}

export function ResumeMatchCard({ match, onResume, onDiscard }: ResumeMatchCardProps) {
  const activePlayer = match.players[match.currentPlayerIndex] ?? match.players[0];
  const variantLabel = match.variantId !== 'classic' ? getVariantMeta(match.variantId)?.name : null;

  return (
    <View style={[styles.card, shadows.board]} testID="resume-match-card">
      <View style={styles.header}>
        <View style={styles.titleRow}>
          <Text style={styles.title}>Resume Match</Text>
          {variantLabel ? (
            <View style={styles.variantBadge} testID="resume-variant-badge">
              <Text style={styles.variantBadgeText}>{variantLabel}</Text>
            </View>
          ) : null}
          {match.pacingMode === 'balanced' ? (
            <View style={styles.variantBadge} testID="resume-pace-badge">
              <Text style={styles.variantBadgeText}>Balanced</Text>
            </View>
          ) : null}
        </View>
        <Text style={styles.metaText}>Turns: {match.turnCount}</Text>
      </View>

      <View style={styles.metaRow}>
        <View style={styles.dotRow}>
          {match.players.map((player) => (
            <View
              key={player.id}
              style={[
                styles.seatDotSmall,
                { backgroundColor: playerPalette[player.color].fill },
              ]}
            />
          ))}
        </View>
        <Text style={styles.turnText} numberOfLines={1}>
          Turn: {activePlayer.name}
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          role="button"
          aria-label="Resume match"
          onPress={onResume}
          style={({ pressed }) => [styles.resumeButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.resumeButtonText}>Resume</Text>
        </Pressable>
        <Pressable
          role="button"
          aria-label="Discard saved match"
          onPress={onDiscard}
          style={({ pressed }) => [styles.discardButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.discardButtonText}>Discard</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.tabletopEdge,
    padding: spacing.md,
    gap: spacing.sm + 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
    flexShrink: 1,
  },
  variantBadge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.blueSoft,
    borderWidth: 1,
    borderColor: colors.blue,
  },
  variantBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: colors.blueDark,
  },
  metaText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  seatDotSmall: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  turnText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  resumeButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.greenDark,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.white,
  },
  discardButton: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
});
