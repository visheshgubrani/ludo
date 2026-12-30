import { useEffect, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Line, Path, Polygon } from 'react-native-svg';

import {
  type LegalMove,
  type MatchState,
  type PlayerColor,
  FINISH_PROGRESS,
  getOuterTile,
  isSafeTile,
} from '@/engine';
import { colors, playerPalette } from '@/theme/tokens';

import { BOARD_GRID_SIZE, getPawnBasePosition } from './board-layout';

const YARD_ORIGIN_MAP: Readonly<Record<PlayerColor, { readonly col: number; readonly row: number }>> = {
  red: { col: 0, row: 9 },
  green: { col: 0, row: 0 },
  yellow: { col: 9, row: 0 },
  blue: { col: 9, row: 9 },
};

const EASE_IN_OUT = Easing.bezier(0.45, 0, 0.55, 1);

export function ActiveYardGlow({
  color,
  boardSize,
  active,
}: {
  readonly color: PlayerColor;
  readonly boardSize: number;
  readonly active: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(active ? 0.8 : 0);

  useEffect(() => {
    cancelAnimation(pulse);
    if (!active) {
      pulse.set(0);
      return;
    }
    if (reducedMotion) {
      pulse.set(0.85);
      return;
    }
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1, { duration: 700, easing: EASE_IN_OUT }),
          withTiming(0.42, { duration: 700, easing: EASE_IN_OUT })
        ),
        -1,
        false
      )
    );
    return () => cancelAnimation(pulse);
  }, [active, reducedMotion, pulse]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: pulse.get(),
  }));

  const cellSize = boardSize / BOARD_GRID_SIZE;
  const origin = YARD_ORIGIN_MAP[color];
  const palette = playerPalette[color];

  return (
    <Animated.View
      pointerEvents="none"
      testID={`active-yard-glow-${color}`}
      style={[
        styles.yardGlow,
        {
          left: origin.col * cellSize,
          top: origin.row * cellSize,
          width: 6 * cellSize,
          height: 6 * cellSize,
          borderColor: colors.white,
          shadowColor: palette.fill,
        },
        animatedStyle,
      ]}
    />
  );
}

type PreviewKind = 'normal' | 'cut' | 'safe' | 'home';

interface LandingMarker {
  readonly key: string;
  readonly x: number;
  readonly y: number;
  readonly kind: PreviewKind;
  readonly color: PlayerColor;
}

function PreviewIcon({
  kind,
  size,
  color,
}: {
  readonly kind: PreviewKind;
  readonly size: number;
  readonly color: string;
}) {
  if (kind === 'cut') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" testID="landing-preview-cut-icon">
        <Line x1={12} y1={2} x2={12} y2={22} stroke={color} strokeWidth={2.2} strokeLinecap="round" />
        <Line x1={2} y1={12} x2={22} y2={12} stroke={color} strokeWidth={2.2} strokeLinecap="round" />
        <Circle cx={12} cy={12} r={5.5} fill="none" stroke={color} strokeWidth={2} />
      </Svg>
    );
  }
  if (kind === 'safe') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" testID="landing-preview-safe-icon">
        <Path
          d="M12 3 L19 6 V11.5 C19 16 15.8 19.6 12 21 C8.2 19.6 5 16 5 11.5 V6 Z"
          fill="rgba(196, 154, 66, 0.32)"
          stroke={color}
          strokeWidth={2}
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  if (kind === 'home') {
    return (
      <Svg width={size} height={size} viewBox="0 0 24 24" testID="landing-preview-home-icon">
        <Polygon
          points="12,3 14.7,8.8 21,9.5 16.3,13.8 17.6,20 12,16.8 6.4,20 7.7,13.8 3,9.5 9.3,8.8"
          fill={colors.crownGold}
          stroke={colors.crownGoldDark}
          strokeWidth={1.6}
          strokeLinejoin="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" testID="landing-preview-normal-icon">
      <Circle cx={12} cy={12} r={4.5} fill={color} />
    </Svg>
  );
}

export function LandingPreviewLayer({
  state,
  legalMoves,
  boardSize,
  visible,
}: {
  readonly state: MatchState;
  readonly legalMoves: readonly LegalMove[];
  readonly boardSize: number;
  readonly visible: boolean;
}) {
  const reducedMotion = useReducedMotion();
  const pulse = useSharedValue(1);

  const markers = useMemo<readonly LandingMarker[]>(() => {
    if (!visible || state.phase !== 'awaiting_move' || legalMoves.length < 2) {
      return [];
    }
    const activePlayer = state.players[state.currentPlayerIndex];
    if (!activePlayer) return [];

    const seen = new Set<string>();
    const result: LandingMarker[] = [];

    for (const move of legalMoves) {
      const point = getPawnBasePosition(activePlayer.color, 0, move.toProgress);
      const key = `${move.toProgress}:${point.x.toFixed(3)}:${point.y.toFixed(3)}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let kind: PreviewKind = 'normal';
      if (move.toProgress === FINISH_PROGRESS) {
        kind = 'home';
      } else if (move.targetOuterTile !== null) {
        const safe = isSafeTile(move.targetOuterTile);
        const hasOpponent =
          !safe &&
          state.pawns.some(
            (pawn) =>
              pawn.playerId !== activePlayer.id &&
              getOuterTile(pawn.color, pawn.progress) === move.targetOuterTile
          );
        kind = hasOpponent ? 'cut' : safe ? 'safe' : 'normal';
      }

      result.push({ key, x: point.x, y: point.y, kind, color: activePlayer.color });
    }
    return result;
  }, [visible, state, legalMoves]);

  useEffect(() => {
    cancelAnimation(pulse);
    if (markers.length === 0 || reducedMotion) {
      pulse.set(1);
      return;
    }
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1.18, { duration: 480, easing: EASE_IN_OUT }),
          withTiming(0.92, { duration: 480, easing: EASE_IN_OUT })
        ),
        -1,
        false
      )
    );
    return () => cancelAnimation(pulse);
  }, [markers.length, reducedMotion, pulse]);

  const pulseStyle = useAnimatedStyle(() => ({
    transform: [{ scale: pulse.get() }],
  }));

  if (markers.length === 0) return null;

  const cellSize = boardSize / BOARD_GRID_SIZE;
  const markerSize = Math.max(12, Math.round(cellSize * 0.62));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="landing-preview-layer">
      {markers.map((marker) => {
        const borderColor =
          marker.kind === 'cut'
            ? colors.cutTarget
            : marker.kind === 'home'
              ? colors.crownGold
              : marker.kind === 'safe'
                ? colors.safeStar
                : playerPalette[marker.color].dark;
        const backgroundColor =
          marker.kind === 'cut'
            ? 'rgba(229, 57, 53, 0.24)'
            : marker.kind === 'home'
              ? 'rgba(245, 197, 66, 0.34)'
              : marker.kind === 'safe'
                ? 'rgba(196, 154, 66, 0.22)'
                : 'rgba(255, 255, 255, 0.45)';
        return (
          <Animated.View
            key={marker.key}
            testID={`landing-preview-${marker.kind}`}
            style={[
              styles.marker,
              {
                width: markerSize,
                height: markerSize,
                borderRadius: markerSize / 2,
                left: marker.x * boardSize - markerSize / 2,
                top: marker.y * boardSize - markerSize / 2,
                borderColor,
                backgroundColor,
                borderWidth: marker.kind === 'cut' ? 2.5 : 1.5,
              },
              marker.kind === 'cut' || marker.kind === 'home' ? pulseStyle : undefined,
            ]}
          >
            <PreviewIcon
              kind={marker.kind}
              size={Math.max(10, Math.round(markerSize * 0.78))}
              color={borderColor}
            />
          </Animated.View>
        );
      })}
    </View>
  );
}

const YARD_RANK_LABELS = ['1st', '2nd', '3rd', '4th'] as const;

export function YardRankCrests({
  players,
  rankings,
  boardSize,
}: {
  readonly players: MatchState['players'];
  readonly rankings: readonly string[];
  readonly boardSize: number;
}) {
  if (rankings.length === 0) return null;
  const cellSize = boardSize / BOARD_GRID_SIZE;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" testID="yard-rank-crests">
      {rankings.map((playerId, index) => {
        const player = players.find((entry) => entry.id === playerId);
        if (!player) return null;
        const origin = YARD_ORIGIN_MAP[player.color];
        const palette = playerPalette[player.color];
        const label = YARD_RANK_LABELS[index] ?? `#${index + 1}`;
        const crestColor =
          index === 0 ? colors.crownGold : index === 1 ? '#C7CCD1' : index === 2 ? '#CD8B5A' : palette.dark;
        return (
          <View
            key={playerId}
            testID={`yard-rank-${player.color}`}
            style={[
              styles.rankCrest,
              {
                left: (origin.col + 3) * cellSize - 26,
                top: (origin.row + 3) * cellSize - 15,
                backgroundColor: crestColor,
              },
            ]}
          >
            <Text style={styles.rankCrestText}>{label}</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  yardGlow: {
    position: 'absolute',
    borderWidth: 3.5,
    borderRadius: 4,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.7,
    shadowRadius: 8,
    elevation: 4,
    zIndex: 5,
  },
  marker: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 120,
  },
  rankCrest: {
    position: 'absolute',
    width: 52,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    borderColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 600,
    shadowColor: colors.ink,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  rankCrestText: {
    fontSize: 13,
    fontWeight: '900',
    color: colors.ink,
  },
});
