import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Rect, Text as SvgText } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { colors, radii, shadows } from '@/theme/tokens';

export const DIE_TUMBLE_DURATION_MS = 360;
export const REDUCED_DIE_DURATION_MS = 100;
const FACE_CYCLE_INTERVAL_MS = 62;

export interface TactileDieProps {
  readonly value: number | null;
  readonly accentColor: string;
  readonly disabled?: boolean;
  readonly rolling?: boolean;
  readonly rollNonce?: number;
  readonly consecutiveSixes?: number;
  readonly forfeited?: boolean;
  readonly compact?: boolean;
  readonly playerName?: string;
  readonly onRoll: () => void;
  readonly onRollAnimationEnd?: () => void;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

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

function nextCycledFace(prev: number): number {
  const offset = 1 + Math.floor(Math.random() * 5);
  return ((prev - 1 + offset) % 6) + 1;
}

function DieFaceSvg({ value, size }: { readonly value: number | null; readonly size: number }) {
  const pips = value === null ? [] : (PIP_COORDS[value] ?? []);
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100" accessible={false}>
      <Rect
        x={4}
        y={4}
        width={92}
        height={92}
        rx={22}
        fill={colors.boardSurface}
        stroke={colors.tabletopEdge}
        strokeWidth={4}
      />
      <Rect
        x={10}
        y={10}
        width={80}
        height={80}
        rx={16}
        fill="none"
        stroke="rgba(255, 255, 255, 0.78)"
        strokeWidth={2.5}
      />
      {value === null ? (
        <SvgText
          x={50}
          y={58}
          textAnchor="middle"
          fontSize={22}
          fontWeight="800"
          fill={colors.inkMuted}
          letterSpacing={1}
        >
          ROLL
        </SvgText>
      ) : (
        pips.map(([cx, cy]) => (
          <Circle
            key={`${cx}-${cy}`}
            testID="die-pip"
            cx={cx}
            cy={cy}
            r={9}
            fill={value === 6 ? colors.red : colors.ink}
          />
        ))
      )}
    </Svg>
  );
}

export function TactileDie({
  value,
  accentColor,
  disabled = false,
  rolling = false,
  rollNonce = 0,
  consecutiveSixes = 0,
  forfeited = false,
  compact = false,
  playerName,
  onRoll,
  onRollAnimationEnd,
}: TactileDieProps) {
  const reducedMotion = useReducedMotion();
  const [cycledState, setCycledState] = useState<{ nonce: number; face: number } | null>(null);
  const translateX = useSharedValue(0);
  const translateY = useSharedValue(0);
  const rotation = useSharedValue(0);
  const scaleX = useSharedValue(1);
  const scaleY = useSharedValue(1);
  const opacity = useSharedValue(1);
  const flareOpacity = useSharedValue(0);

  const onEndRef = useRef(onRollAnimationEnd);
  useEffect(() => {
    onEndRef.current = onRollAnimationEnd;
  }, [onRollAnimationEnd]);

  const notifyEnd = useCallback(() => {
    onEndRef.current?.();
  }, []);

  const lastTriggerRef = useRef<string | null>(null);
  const wasRollingRef = useRef(false);

  // Rapid face-cycling while tumbling so the authoritative engine face isn't leaked early.
  useEffect(() => {
    if (!rolling || reducedMotion) {
      return;
    }
    let current = ((value ?? 1) % 6) + 1;
    const intervalId = setInterval(() => {
      current = nextCycledFace(current);
      setCycledState({ nonce: rollNonce, face: current });
    }, FACE_CYCLE_INTERVAL_MS);
    return () => {
      clearInterval(intervalId);
    };
  }, [rolling, rollNonce, reducedMotion, value]);

  // Shake flash when triple-6 forfeits a turn.
  useEffect(() => {
    if (!forfeited || reducedMotion) {
      translateX.set(0);
      return;
    }
    cancelAnimation(translateX);
    translateX.set(
      withSequence(
        withTiming(-6, { duration: 45, easing: EASE_OUT }),
        withTiming(6, { duration: 55, easing: EASE_OUT }),
        withTiming(-4, { duration: 50, easing: EASE_OUT }),
        withTiming(4, { duration: 50, easing: EASE_OUT }),
        withTiming(0, { duration: 45, easing: EASE_OUT })
      )
    );
    return () => cancelAnimation(translateX);
  }, [forfeited, rollNonce, reducedMotion, translateX]);

  useEffect(() => {
    if (!rolling) {
      const justFinishedRoll = wasRollingRef.current;
      wasRollingRef.current = false;
      lastTriggerRef.current = null;
      cancelAnimation(translateY);
      cancelAnimation(rotation);
      cancelAnimation(scaleX);
      cancelAnimation(scaleY);
      cancelAnimation(opacity);
      cancelAnimation(flareOpacity);
      translateY.set(0);
      rotation.set(0);
      opacity.set(1);

      if (justFinishedRoll && value === 6 && !reducedMotion) {
        scaleX.set(withSequence(withTiming(1.14, { duration: 90, easing: EASE_OUT }), withSpring(1, { duration: 180, dampingRatio: 0.65 })));
        scaleY.set(withSequence(withTiming(1.14, { duration: 90, easing: EASE_OUT }), withSpring(1, { duration: 180, dampingRatio: 0.65 })));
        flareOpacity.set(withSequence(withTiming(0.95, { duration: 70, easing: EASE_OUT }), withTiming(0, { duration: 360, easing: EASE_OUT })));
      } else {
        scaleX.set(1);
        scaleY.set(1);
        flareOpacity.set(0);
      }
      return;
    }

    wasRollingRef.current = true;
    const triggerKey = `roll:${rollNonce}`;
    if (lastTriggerRef.current === triggerKey) {
      return;
    }
    lastTriggerRef.current = triggerKey;

    cancelAnimation(translateY);
    cancelAnimation(rotation);
    cancelAnimation(scaleX);
    cancelAnimation(scaleY);
    cancelAnimation(opacity);
    cancelAnimation(flareOpacity);
    flareOpacity.set(0);

    const handleEnd = (finished?: boolean) => {
      'worklet';
      if (finished) {
        scheduleOnRN(notifyEnd);
      }
    };

    if (reducedMotion) {
      translateY.set(0);
      rotation.set(0);
      scaleX.set(
        withSequence(
          withTiming(0.96, { duration: 40, easing: EASE_OUT }),
          withTiming(1, { duration: REDUCED_DIE_DURATION_MS - 40, easing: EASE_OUT })
        )
      );
      scaleY.set(
        withSequence(
          withTiming(0.96, { duration: 40, easing: EASE_OUT }),
          withTiming(1, { duration: REDUCED_DIE_DURATION_MS - 40, easing: EASE_OUT })
        )
      );
      opacity.set(
        withSequence(
          withTiming(0.68, { duration: 40, easing: EASE_OUT }),
          withTiming(1, { duration: REDUCED_DIE_DURATION_MS - 40, easing: EASE_OUT }, handleEnd)
        )
      );
      return () => {
        cancelAnimation(translateY);
        cancelAnimation(rotation);
        cancelAnimation(scaleX);
        cancelAnimation(scaleY);
        cancelAnimation(opacity);
      };
    }

    opacity.set(1);
    translateY.set(
      withSequence(
        withTiming(-18, { duration: DIE_TUMBLE_DURATION_MS * 0.36, easing: EASE_OUT }),
        withSpring(0, { duration: DIE_TUMBLE_DURATION_MS * 0.64, dampingRatio: 0.62 })
      )
    );
    rotation.set(
      withSequence(
        withTiming(-200, { duration: DIE_TUMBLE_DURATION_MS * 0.5, easing: EASE_OUT }),
        withTiming(14, { duration: DIE_TUMBLE_DURATION_MS * 0.22, easing: EASE_OUT }),
        withSpring(0, { duration: DIE_TUMBLE_DURATION_MS * 0.28, dampingRatio: 0.68 })
      )
    );
    scaleX.set(
      withSequence(
        withTiming(1.12, { duration: 55, easing: EASE_OUT }),
        withTiming(0.88, { duration: 95, easing: EASE_OUT }),
        withTiming(1.08, { duration: 85, easing: EASE_OUT }),
        withSpring(1, { duration: 125, dampingRatio: 0.72 })
      )
    );
    scaleY.set(
      withSequence(
        withTiming(0.88, { duration: 55, easing: EASE_OUT }),
        withTiming(1.12, { duration: 95, easing: EASE_OUT }),
        withTiming(0.94, { duration: 85, easing: EASE_OUT }),
        withSpring(1, { duration: 125, dampingRatio: 0.72 }, handleEnd)
      )
    );

    return () => {
      cancelAnimation(translateY);
      cancelAnimation(rotation);
      cancelAnimation(scaleX);
      cancelAnimation(scaleY);
      cancelAnimation(opacity);
    };
  }, [
    rolling,
    rollNonce,
    reducedMotion,
    value,
    notifyEnd,
    translateY,
    rotation,
    scaleX,
    scaleY,
    opacity,
    flareOpacity,
  ]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateX: translateX.get() },
      { translateY: translateY.get() },
      { scaleX: scaleX.get() },
      { scaleY: scaleY.get() },
      { rotate: `${rotation.get()}deg` },
    ],
  }));

  const flareStyle = useAnimatedStyle(() => ({
    opacity: flareOpacity.get(),
  }));

  const isLocked = disabled || rolling;
  const activeCycledFace = cycledState?.nonce === rollNonce ? cycledState.face : null;
  const fallbackCycledFace = ((value ?? 1) % 6) + 1;
  const shownValue =
    rolling && !reducedMotion ? (activeCycledFace ?? fallbackCycledFace) : value;
  const showStreak = consecutiveSixes === 1 || consecutiveSixes === 2;
  const socketSize = compact ? 54 : 86;
  const svgSize = compact ? 42 : 68;
  const label =
    value === null
      ? playerName
        ? `Roll die for ${playerName}`
        : 'Roll die'
      : playerName
        ? `Die shows ${value}, ${playerName}'s turn`
        : `Die shows ${value}`;

  return (
    <View style={styles.outer}>
      <Pressable
        role="button"
        aria-label={label}
        aria-disabled={isLocked}
        disabled={isLocked}
        onPress={() => {
          if (!isLocked) {
            onRoll();
          }
        }}
        pressRetentionOffset={12}
        testID="tactile-die"
        style={({ pressed }) => [
          styles.socket,
          {
            width: socketSize,
            height: socketSize,
            borderRadius: compact ? radii.md : radii.lg,
            borderColor: value === 6 && !rolling ? colors.sixFlare : accentColor,
          },
          isLocked && styles.socketDisabled,
          pressed && !isLocked && styles.socketPressed,
        ]}
      >
        <Animated.View
          pointerEvents="none"
          testID="die-six-flare"
          style={[
            styles.flareRing,
            {
              width: socketSize + 8,
              height: socketSize + 8,
              borderRadius: compact ? radii.md + 4 : radii.lg + 4,
            },
            flareStyle,
          ]}
        />
        <Animated.View style={[styles.dieWrap, shadows.die, animatedStyle]}>
          <DieFaceSvg value={shownValue} size={svgSize} />
        </Animated.View>
      </Pressable>
      {showStreak ? (
        <View style={styles.streakRow} testID="die-streak-pips">
          {[0, 1].map((idx) => (
            <View
              key={idx}
              style={[
                styles.streakPip,
                idx < consecutiveSixes
                  ? consecutiveSixes === 2
                    ? styles.streakPipDanger
                    : styles.streakPipWarm
                  : styles.streakPipEmpty,
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    alignItems: 'center',
    gap: 3,
  },
  socket: {
    borderWidth: 3,
    backgroundColor: colors.hudSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flareRing: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: colors.sixFlare,
  },
  socketPressed: {
    transform: [{ scale: 0.95 }],
  },
  socketDisabled: {
    opacity: 0.72,
  },
  dieWrap: {
    borderRadius: radii.md,
  },
  streakRow: {
    flexDirection: 'row',
    gap: 4,
  },
  streakPip: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    borderWidth: 1,
    borderColor: colors.boardFrameDark,
  },
  streakPipWarm: {
    backgroundColor: colors.sixFlare,
  },
  streakPipDanger: {
    backgroundColor: colors.cutTarget,
  },
  streakPipEmpty: {
    backgroundColor: colors.boardSurface,
  },
});
