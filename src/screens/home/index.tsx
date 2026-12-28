import * as Haptics from 'expo-haptics';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Rect } from 'react-native-svg';

import { type MatchState, applyMove, createMatch, getLegalMoves, rollDice } from '@/engine';
import {
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from '@/storage/match-storage';
import { colors, radii, shadows, spacing } from '@/theme/tokens';

const INITIAL_SEED = 20261228;
const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

function createInitialMatch(): MatchState {
  return createMatch({
    seed: INITIAL_SEED,
    players: [
      { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Player 2', color: 'yellow', kind: 'cpu' },
    ],
  });
}

const PIP_COORDS: Record<number, readonly (readonly [number, number])[]> = {
  1: [[50, 50]],
  2: [
    [28, 28],
    [72, 72],
  ],
  3: [
    [28, 28],
    [50, 50],
    [72, 72],
  ],
  4: [
    [28, 28],
    [72, 28],
    [28, 72],
    [72, 72],
  ],
  5: [
    [28, 28],
    [72, 28],
    [50, 50],
    [28, 72],
    [72, 72],
  ],
  6: [
    [28, 25],
    [72, 25],
    [28, 50],
    [72, 50],
    [28, 75],
    [72, 75],
  ],
};

function DieFace({ value }: { value: number | null }) {
  const pips = value === null ? [] : (PIP_COORDS[value] ?? []);
  return (
    <Svg width={112} height={112} viewBox="0 0 100 100">
      <Rect
        x={4}
        y={4}
        width={92}
        height={92}
        rx={20}
        fill={colors.boardSurface}
        stroke={colors.tabletopEdge}
        strokeWidth={3}
      />
      {pips.map(([cx, cy]) => (
        <Circle
          key={`${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r={8.5}
          fill={value === 6 ? colors.red : colors.ink}
        />
      ))}
    </Svg>
  );
}

export function HomeScreen() {
  const [match, setMatch] = useState<MatchState>(createInitialMatch);
  const matchRef = useRef<MatchState>(match);
  const [hydrated, setHydrated] = useState(false);

  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(1);
  const rotation = useSharedValue(0);

  useEffect(() => {
    let active = true;
    loadMatchSnapshot()
      .then((saved) => {
        if (active && saved !== null) {
          matchRef.current = saved;
          setMatch(saved);
        }
      })
      .catch(() => {
        // Fallback to initial match state if local storage read fails.
      })
      .finally(() => {
        if (active) {
          setHydrated(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const dieAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.get() }, { rotate: `${rotation.get()}deg` }],
  }));

  function handleRoll() {
    if (!hydrated) {
      return;
    }
    const base = matchRef.current.phase === 'finished' ? createInitialMatch() : matchRef.current;
    const rolled = rollDice(base);
    if (!rolled.ok) {
      return;
    }
    let next = rolled.state;
    if (next.phase === 'awaiting_move') {
      const [firstMove] = getLegalMoves(next);
      if (firstMove) {
        const moved = applyMove(next, firstMove.pawnId);
        if (moved.ok) {
          next = moved.state;
        }
      }
    }
    matchRef.current = next;
    setMatch(next);
    void saveMatchSnapshot(next).catch(() => {});
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});

    if (reducedMotion) {
      return;
    }

    scale.set(
      withSequence(
        withTiming(0.88, { duration: 80, easing: EASE_OUT }),
        withSpring(1, { duration: 320, dampingRatio: 0.65 })
      )
    );
    rotation.set(
      withSequence(
        withTiming(-12, { duration: 90, easing: EASE_OUT }),
        withSpring(0, { duration: 340, dampingRatio: 0.72 })
      )
    );
  }

  function handleReset() {
    if (!hydrated) {
      return;
    }
    const fresh = createInitialMatch();
    matchRef.current = fresh;
    setMatch(fresh);
    void clearMatchSnapshot().catch(() => {});
  }

  return (
    <View style={styles.container}>
      <Text role="heading" style={styles.title}>
        Ludo
      </Text>
      <Text style={styles.subtitle}>Classic Tabletop</Text>

      <View style={styles.tray}>
        <Animated.View
          accessible
          aria-label={match.lastRoll === null ? 'Die not rolled yet' : `Die shows ${match.lastRoll}`}
          style={[styles.dieWrap, dieAnimatedStyle]}
        >
          <DieFace value={match.lastRoll} />
        </Animated.View>

        <Text style={styles.valueLabel}>
          {match.lastRoll === null ? 'Tap Roll to start' : `Last roll: ${match.lastRoll}`}
        </Text>
        <Text style={styles.metaLabel}>
          {hydrated ? `Turns: ${match.turnCount}` : 'Loading match...'}
        </Text>
      </View>

      <View style={styles.actions}>
        <Pressable
          role="button"
          aria-label="Roll die"
          aria-disabled={!hydrated}
          disabled={!hydrated}
          onPress={handleRoll}
          style={({ pressed }) => [
            styles.primaryButton,
            !hydrated && styles.buttonDisabled,
            pressed && hydrated && styles.buttonPressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>Roll</Text>
        </Pressable>

        <Pressable
          role="button"
          aria-label="Reset match"
          aria-disabled={!hydrated}
          disabled={!hydrated}
          onPress={handleReset}
          style={({ pressed }) => [
            styles.secondaryButton,
            !hydrated && styles.buttonDisabled,
            pressed && hydrated && styles.buttonPressed,
          ]}
        >
          <Text style={styles.secondaryButtonText}>Reset</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tabletop,
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
  },
  title: {
    fontSize: 44,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -1,
  },
  subtitle: {
    marginTop: -spacing.md,
    fontSize: 16,
    fontWeight: '600',
    color: colors.inkMuted,
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  tray: {
    width: '100%',
    maxWidth: 320,
    alignItems: 'center',
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    paddingVertical: spacing.xl,
    paddingHorizontal: spacing.lg,
    borderWidth: 2,
    borderColor: colors.tabletopEdge,
    ...shadows.board,
  },
  dieWrap: {
    borderRadius: radii.md,
    ...shadows.die,
  },
  valueLabel: {
    marginTop: spacing.lg,
    fontSize: 22,
    fontWeight: '700',
    color: colors.ink,
  },
  metaLabel: {
    marginTop: spacing.xs,
    fontSize: 14,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  actions: {
    width: '100%',
    maxWidth: 320,
    gap: spacing.sm,
  },
  primaryButton: {
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: colors.red,
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: 4,
    borderBottomColor: colors.redDark,
  },
  primaryButtonText: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 0.5,
  },
  secondaryButton: {
    height: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    backgroundColor: colors.boardSurface,
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
});
