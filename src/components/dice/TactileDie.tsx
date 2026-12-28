import { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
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
import Svg, { Circle, Rect } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { colors, radii, shadows } from '@/theme/tokens';

export const DIE_TUMBLE_DURATION_MS = 300;
export const REDUCED_DIE_DURATION_MS = 100;

export interface TactileDieProps {
  readonly value: number | null;
  readonly accentColor: string;
  readonly disabled?: boolean;
  readonly rolling?: boolean;
  readonly rollNonce?: number;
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

function DieFaceSvg({ value }: { readonly value: number | null }) {
  const pips = value === null ? [] : (PIP_COORDS[value] ?? []);
  return (
    <Svg width={68} height={68} viewBox="0 0 100 100" accessible={false}>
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
        stroke="rgba(255, 255, 255, 0.7)"
        strokeWidth={2.5}
      />
      {pips.map(([cx, cy]) => (
        <Circle
          key={`${cx}-${cy}`}
          cx={cx}
          cy={cy}
          r={9}
          fill={value === 6 ? colors.red : colors.ink}
        />
      ))}
    </Svg>
  );
}

export function TactileDie({
  value,
  accentColor,
  disabled = false,
  rolling = false,
  rollNonce = 0,
  playerName,
  onRoll,
  onRollAnimationEnd,
}: TactileDieProps) {
  const reducedMotion = useReducedMotion();
  const translateY = useSharedValue(0);
  const rotation = useSharedValue(0);
  const scale = useSharedValue(1);
  const opacity = useSharedValue(1);

  const onEndRef = useRef(onRollAnimationEnd);
  useEffect(() => {
    onEndRef.current = onRollAnimationEnd;
  }, [onRollAnimationEnd]);

  const notifyEnd = useCallback(() => {
    onEndRef.current?.();
  }, []);

  const lastTriggerRef = useRef<string | null>(null);

  useEffect(() => {
    if (!rolling) {
      lastTriggerRef.current = null;
      cancelAnimation(translateY);
      cancelAnimation(rotation);
      cancelAnimation(scale);
      cancelAnimation(opacity);
      translateY.set(0);
      rotation.set(0);
      scale.set(1);
      opacity.set(1);
      return;
    }
    const triggerKey = `roll:${rollNonce}`;
    if (lastTriggerRef.current === triggerKey) {
      return;
    }
    lastTriggerRef.current = triggerKey;

    cancelAnimation(translateY);
    cancelAnimation(rotation);
    cancelAnimation(scale);
    cancelAnimation(opacity);

    const handleEnd = (finished?: boolean) => {
      if (finished) {
        scheduleOnRN(notifyEnd);
      }
    };

    if (reducedMotion) {
      translateY.set(0);
      rotation.set(0);
      scale.set(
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
        cancelAnimation(scale);
        cancelAnimation(opacity);
      };
    }

    opacity.set(1);
    translateY.set(
      withSequence(
        withTiming(-16, { duration: DIE_TUMBLE_DURATION_MS * 0.35, easing: EASE_OUT }),
        withSpring(0, { duration: DIE_TUMBLE_DURATION_MS * 0.65, dampingRatio: 0.62 })
      )
    );
    rotation.set(
      withSequence(
        withTiming(-18, { duration: DIE_TUMBLE_DURATION_MS * 0.25, easing: EASE_OUT }),
        withTiming(16, { duration: DIE_TUMBLE_DURATION_MS * 0.28, easing: EASE_OUT }),
        withSpring(0, { duration: DIE_TUMBLE_DURATION_MS * 0.47, dampingRatio: 0.68 })
      )
    );
    scale.set(
      withSequence(
        withTiming(0.86, { duration: 75, easing: EASE_OUT }),
        withTiming(1.08, { duration: 95, easing: EASE_OUT }),
        withSpring(1, { duration: 130, dampingRatio: 0.72 }, handleEnd)
      )
    );

    return () => {
      cancelAnimation(translateY);
      cancelAnimation(rotation);
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [rolling, rollNonce, reducedMotion, notifyEnd, translateY, rotation, scale, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [
      { translateY: translateY.get() },
      { scale: scale.get() },
      { rotate: `${rotation.get()}deg` },
    ],
  }));

  const isLocked = disabled || rolling;
  const label =
    value === null
      ? playerName
        ? `Roll die for ${playerName}`
        : 'Roll die'
      : playerName
        ? `Die shows ${value}, ${playerName}'s turn`
        : `Die shows ${value}`;

  return (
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
          borderColor: accentColor,
        },
        isLocked && styles.socketDisabled,
        pressed && !isLocked && styles.socketPressed,
      ]}
    >
      <Animated.View style={[styles.dieWrap, shadows.die, animatedStyle]}>
        <DieFaceSvg value={value} />
      </Animated.View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  socket: {
    width: 86,
    height: 86,
    borderRadius: radii.lg,
    borderWidth: 3,
    backgroundColor: colors.hudSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  socketPressed: {
    transform: [{ scale: 0.96 }],
  },
  socketDisabled: {
    opacity: 0.65,
  },
  dieWrap: {
    borderRadius: radii.md,
  },
});
