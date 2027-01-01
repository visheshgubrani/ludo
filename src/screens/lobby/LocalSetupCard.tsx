import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { type PacingMode, type PlayerKind, SUPPORTED_VARIANTS, getDefaultSeatColors } from '@/engine';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export type PlayerCount = 2 | 3 | 4;

export interface SeatDraft {
  readonly name: string;
  readonly kind: PlayerKind;
}

export const PLAYER_COUNTS: readonly PlayerCount[] = [2, 3, 4];
export const PACING_MODES: readonly {
  readonly id: PacingMode;
  readonly label: string;
  readonly detail: string;
}[] = [
  { id: 'balanced', label: 'Balanced', detail: '1 out · fair dice' },
  { id: 'classic', label: 'Classic', detail: '4 in yard · 1/6 dice' },
];

export function defaultSeatName(index: number, kind: PlayerKind): string {
  return kind === 'cpu' ? `CPU ${index + 1}` : `Player ${index + 1}`;
}

export interface LocalSetupCardProps {
  readonly playerCount: PlayerCount;
  readonly variantId: string;
  readonly pacingMode: PacingMode;
  readonly seats: readonly SeatDraft[];
  readonly starting: boolean;
  readonly errorMessage: string | null;
  readonly onSelectCount: (count: PlayerCount) => void;
  readonly onSelectVariant: (variantId: string) => void;
  readonly onSelectPacingMode: (mode: PacingMode) => void;
  readonly onNameChange: (index: number, value: string) => void;
  readonly onToggleKind: (index: number) => void;
  readonly onStartMatch: () => void;
}

export function LocalSetupCard({
  playerCount,
  variantId,
  pacingMode,
  seats,
  starting,
  errorMessage,
  onSelectCount,
  onSelectVariant,
  onSelectPacingMode,
  onNameChange,
  onToggleKind,
  onStartMatch,
}: LocalSetupCardProps) {
  const seatColors = getDefaultSeatColors(playerCount);
  const humanCount = seats.slice(0, playerCount).filter((seat) => seat.kind === 'human').length;

  return (
    <View style={[styles.card, shadows.board]}>
      <Text style={styles.sectionTitle}>New Match</Text>

      <View style={styles.segmented} role="radiogroup" accessibilityLabel="Local variant">
        {SUPPORTED_VARIANTS.map((variant) => {
          const selected = variantId === variant.id;
          return (
            <Pressable
              key={variant.id}
              role="radio"
              aria-label={`Local variant ${variant.name}`}
              aria-checked={selected}
              accessibilityState={{ checked: selected }}
              onPress={() => onSelectVariant(variant.id)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {variant.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.segmented} role="radiogroup" accessibilityLabel="Local pace">
        {PACING_MODES.map((mode) => {
          const selected = pacingMode === mode.id;
          return (
            <Pressable
              key={mode.id}
              role="radio"
              aria-label={`Local pace ${mode.label}`}
              aria-checked={selected}
              accessibilityState={{ checked: selected }}
              onPress={() => onSelectPacingMode(mode.id)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {mode.label}
              </Text>
              <Text style={[styles.segmentDetail, selected && styles.segmentDetailSelected]}>
                {mode.detail}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.segmented} role="radiogroup" accessibilityLabel="Player count">
        {PLAYER_COUNTS.map((count) => {
          const selected = playerCount === count;
          return (
            <Pressable
              key={count}
              role="radio"
              aria-label={`${count} players`}
              aria-checked={selected}
              accessibilityState={{ checked: selected }}
              onPress={() => onSelectCount(count)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {count}P
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.seatList}>
        {seatColors.map((color, index) => {
          const seat = seats[index];
          const palette = playerPalette[color];
          const isOnlyHuman = seat.kind === 'human' && humanCount <= 1;

          return (
            <View key={color} style={styles.seatRow} testID={`lobby-seat-${index}`}>
              <View
                style={[
                  styles.seatDot,
                  { backgroundColor: palette.fill, borderColor: palette.dark },
                ]}
              />
              <TextInput
                style={styles.nameInput}
                value={seat.name}
                onChangeText={(text) => onNameChange(index, text)}
                placeholder={defaultSeatName(index, seat.kind)}
                placeholderTextColor={colors.inkMuted}
                maxLength={20}
                accessibilityLabel={`Player ${index + 1} name`}
              />
              <Pressable
                role="button"
                aria-label={`Set player ${index + 1} to ${seat.kind === 'human' ? 'CPU' : 'Human'}`}
                aria-disabled={isOnlyHuman}
                disabled={isOnlyHuman}
                onPress={() => onToggleKind(index)}
                style={({ pressed }) => [
                  styles.kindToggle,
                  seat.kind === 'cpu' && styles.kindToggleCpu,
                  isOnlyHuman && styles.buttonDisabled,
                  pressed && !isOnlyHuman && styles.buttonPressed,
                ]}
              >
                <Text
                  style={[
                    styles.kindToggleText,
                    seat.kind === 'cpu' && styles.kindToggleTextCpu,
                  ]}
                >
                  {seat.kind === 'human' ? 'Human' : 'CPU'}
                </Text>
              </Pressable>
            </View>
          );
        })}
      </View>

      {humanCount <= 1 ? (
        <Text style={styles.hintText}>At least 1 human player is required</Text>
      ) : null}

      {errorMessage !== null ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <Pressable
        role="button"
        aria-label="Start Match"
        aria-disabled={starting}
        disabled={starting}
        onPress={onStartMatch}
        style={({ pressed }) => [
          styles.startButton,
          starting && styles.buttonDisabled,
          pressed && !starting && styles.buttonPressed,
        ]}
      >
        <Text style={styles.startButtonText}>
          {starting ? 'Starting...' : 'Start Match'}
        </Text>
      </Pressable>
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
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.hudSurface,
    borderRadius: radii.pill,
    padding: 4,
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    gap: 4,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentSelected: {
    backgroundColor: colors.ink,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  segmentTextSelected: {
    color: colors.white,
  },
  segmentDetail: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  segmentDetailSelected: {
    color: colors.tabletop,
  },
  seatList: {
    gap: spacing.sm,
  },
  seatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  seatDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    flexShrink: 0,
  },
  nameInput: {
    flex: 1,
    minHeight: 44,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    backgroundColor: colors.hudSurface,
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  kindToggle: {
    minWidth: 74,
    minHeight: 44,
    paddingHorizontal: spacing.sm + 2,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kindToggleCpu: {
    backgroundColor: colors.hudSurface,
    borderColor: colors.inkMuted,
  },
  kindToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  kindToggleTextCpu: {
    color: colors.inkMuted,
  },
  hintText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.red,
  },
  startButton: {
    minHeight: 52,
    borderRadius: radii.pill,
    backgroundColor: colors.red,
    borderWidth: 1.5,
    borderColor: colors.redDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  startButtonText: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.white,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
