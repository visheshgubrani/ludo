import { Pressable, StyleSheet, Text, View } from 'react-native';

import { TactileDie, type TactileDieProps } from '@/components/dice/TactileDie';
import { PAWNS_PER_PLAYER, type PlayerState } from '@/engine';
import { colors, playerPalette, radii, spacing } from '@/theme/tokens';

export interface CornerPlayerPodProps {
  readonly player: PlayerState;
  readonly finishedCount: number;
  readonly isActive: boolean;
  readonly rankLabel: string | null;
  readonly statusTag: string | null;
  readonly align?: 'left' | 'right';
  readonly dieProps?: Omit<TactileDieProps, 'accentColor' | 'compact' | 'playerName'>;
}

export function CornerPlayerPod({
  player,
  finishedCount,
  isActive,
  rankLabel,
  statusTag,
  align = 'left',
  dieProps,
}: CornerPlayerPodProps) {
  const palette = playerPalette[player.color];
  const showDie = isActive && dieProps !== undefined;
  const canTapPodToRoll = showDie && !dieProps.disabled && !dieProps.rolling;

  const infoContent = (
    <View style={[styles.infoCol, align === 'right' && styles.infoColRight]}>
      <View style={[styles.topLine, align === 'right' && styles.rowReverse]}>
        <View style={[styles.colorDot, { backgroundColor: palette.fill, borderColor: palette.dark }]} />
        <Text style={styles.name} numberOfLines={1}>
          {player.name}
        </Text>
      </View>

      <View style={[styles.metaLine, align === 'right' && styles.rowReverse]}>
        <View style={styles.pipsRow} accessibilityLabel={`${finishedCount} of ${PAWNS_PER_PLAYER} home`}>
          {Array.from({ length: PAWNS_PER_PLAYER }, (_, idx) => (
            <View
              key={idx}
              style={[
                styles.homePip,
                idx < finishedCount
                  ? { backgroundColor: palette.fill, borderColor: palette.dark }
                  : styles.homePipEmpty,
              ]}
            />
          ))}
        </View>
        <Text style={styles.progressText}>
          {finishedCount}/{PAWNS_PER_PLAYER}
        </Text>
        {rankLabel !== null ? (
          <View style={[styles.badge, { backgroundColor: palette.fill }]}>
            <Text style={styles.badgeText}>{rankLabel}</Text>
          </View>
        ) : statusTag !== null ? (
          <View style={styles.tagBadge}>
            <Text style={styles.tagBadgeText}>{statusTag}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );

  const dieNode = showDie ? (
    <TactileDie
      compact
      accentColor={palette.fill}
      playerName={player.name}
      {...dieProps}
    />
  ) : null;

  const body = (
    <View style={[styles.innerRow, align === 'right' && styles.rowReverse]}>
      {infoContent}
      {dieNode}
    </View>
  );

  const podStyle = [
    styles.pod,
    {
      borderColor: isActive ? palette.fill : colors.tabletopEdge,
      backgroundColor: isActive ? palette.soft : colors.boardSurface,
      shadowColor: palette.fill,
    },
    isActive && styles.podActive,
  ];

  if (canTapPodToRoll) {
    return (
      <Pressable
        testID={`hud-player-${player.id}`}
        accessibilityState={{ selected: isActive }}
        onPress={dieProps.onRoll}
        style={({ pressed }) => [...podStyle, pressed && styles.podPressed]}
      >
        {body}
      </Pressable>
    );
  }

  return (
    <View
      testID={`hud-player-${player.id}`}
      accessibilityState={{ selected: isActive }}
      style={podStyle}
    >
      {body}
    </View>
  );
}

const styles = StyleSheet.create({
  pod: {
    flex: 1,
    minWidth: 0,
    minHeight: 62,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 2,
    justifyContent: 'center',
  },
  podActive: {
    borderWidth: 2.5,
    borderBottomWidth: 4,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 4,
  },
  podPressed: {
    transform: [{ scale: 0.98 }],
  },
  innerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  rowReverse: {
    flexDirection: 'row-reverse',
  },
  infoCol: {
    flex: 1,
    minWidth: 0,
    gap: 5,
  },
  infoColRight: {
    alignItems: 'flex-end',
  },
  topLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  colorDot: {
    width: 11,
    height: 11,
    borderRadius: 5.5,
    borderWidth: 1.5,
    flexShrink: 0,
  },
  name: {
    flexShrink: 1,
    fontSize: 13,
    fontWeight: '800',
    color: colors.ink,
  },
  metaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flexWrap: 'wrap',
  },
  pipsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  homePip: {
    width: 8,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
  },
  homePipEmpty: {
    backgroundColor: colors.boardSurface,
    borderColor: colors.boardFrameDark,
    opacity: 0.65,
  },
  progressText: {
    fontSize: 10,
    fontWeight: '700',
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
  tagBadge: {
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1,
    borderColor: colors.tabletopEdge,
  },
  tagBadgeText: {
    fontSize: 9,
    fontWeight: '700',
    color: colors.inkMuted,
  },
});
