import { memo, useEffect, useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import type { PlayerColor } from '@/engine';
import { colors, playerPalette } from '@/theme/tokens';

import type { BoardPoint } from './board-layout';

export const STEP_DURATION_MS = 125;
export const DEPLOY_DURATION_MS = 220;
export const RETURN_DURATION_MS = 260;
export const REDUCED_MOVE_DURATION_MS = 100;

export type PawnMoveKind = 'hop' | 'deploy' | 'captured_return';

export interface PawnMoveAnimation {
  readonly key: string;
  readonly waypoints: readonly BoardPoint[];
  readonly kind: PawnMoveKind;
  readonly delayMs: number;
  readonly seqId?: string;
}

export interface PawnTokenProps {
  readonly pawnId: string;
  readonly color: PlayerColor;
  readonly centerX: number;
  readonly centerY: number;
  readonly boardSize: number;
  readonly size: number;
  readonly stackScale: number;
  readonly zIndex: number;
  readonly isSelectable: boolean;
  readonly disabled?: boolean;
  readonly moveAnimation?: PawnMoveAnimation | null;
  readonly onMoveComplete?: (seqId: string) => void;
  readonly onPress: (pawnId: string) => void;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

const PawnGraphic = memo(function PawnGraphic({
  color,
  size,
}: {
  readonly color: PlayerColor;
  readonly size: number;
}) {
  const palette = playerPalette[color];
  return (
    <Svg width={size} height={size} viewBox="0 0 40 40" accessible={false}>
      {/* Grounded contact shadow */}
      <Ellipse cx={20} cy={32.5} rx={12.5} ry={4.8} fill="rgba(42, 33, 24, 0.28)" />
      {/* Base rim */}
      <Circle
        cx={20}
        cy={21.5}
        r={13.5}
        fill={palette.dark}
        stroke={colors.pawnRim}
        strokeWidth={2.4}
      />
      {/* Sculpted glossy dome */}
      <Circle cx={20} cy={18.5} r={12.2} fill={palette.fill} />
      {/* Inner recessed crown ring */}
      <Circle cx={20} cy={17.5} r={7.2} fill={palette.dark} opacity={0.28} />
      <Circle cx={20} cy={16.5} r={6.1} fill={palette.fill} />
      {/* Specular gloss highlight */}
      <Path
        d="M 12.2 14.2 C 13.8 9.2, 20.6 7.8, 25.5 10.6 C 21.8 10.6, 16.5 12.2, 12.2 14.2 Z"
        fill={colors.pawnGloss}
      />
      <Circle cx={15.6} cy={12.6} r={2.1} fill={colors.white} opacity={0.72} />
    </Svg>
  );
});

export function PawnToken({
  pawnId,
  color,
  centerX,
  centerY,
  boardSize,
  size,
  stackScale,
  zIndex,
  isSelectable,
  disabled = false,
  moveAnimation = null,
  onMoveComplete,
  onPress,
}: PawnTokenProps) {
  const reducedMotion = useReducedMotion();
  const tx = useSharedValue(centerX - size / 2);
  const ty = useSharedValue(centerY - size / 2);
  const liftY = useSharedValue(0);
  const scale = useSharedValue(stackScale);
  const hopScale = useSharedValue(1);
  const pulse = useSharedValue(1);
  const pulseOpacity = useSharedValue(isSelectable ? 0.85 : 0);
  const lastMoveKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const targetX = centerX - size / 2;
    const targetY = centerY - size / 2;

    const finalSeqId = moveAnimation?.seqId;

    if (
      moveAnimation &&
      moveAnimation.key !== lastMoveKeyRef.current &&
      moveAnimation.waypoints.length > 0
    ) {
      lastMoveKeyRef.current = moveAnimation.key;
      cancelAnimation(tx);
      cancelAnimation(ty);
      cancelAnimation(liftY);
      cancelAnimation(hopScale);

      const notifyComplete = (finished?: boolean) => {
        'worklet';
        if (finished && finalSeqId && onMoveComplete) {
          scheduleOnRN(onMoveComplete, finalSeqId);
        }
      };

      if (reducedMotion) {
        liftY.set(0);
        hopScale.set(1);
        tx.set(
          withDelay(
            moveAnimation.delayMs,
            withTiming(targetX, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT })
          )
        );
        ty.set(
          withDelay(
            moveAnimation.delayMs,
            withTiming(
              targetY,
              { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT },
              notifyComplete
            )
          )
        );
        scale.set(withTiming(stackScale, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT }));
        return;
      }

      if (moveAnimation.kind === 'captured_return') {
        const liftHeight = Math.round(size * 0.65);
        tx.set(
          withDelay(
            moveAnimation.delayMs,
            withTiming(targetX, { duration: RETURN_DURATION_MS, easing: EASE_OUT })
          )
        );
        ty.set(
          withDelay(
            moveAnimation.delayMs,
            withTiming(targetY, { duration: RETURN_DURATION_MS, easing: EASE_OUT }, notifyComplete)
          )
        );
        liftY.set(
          withDelay(
            moveAnimation.delayMs,
            withSequence(
              withTiming(-liftHeight, { duration: RETURN_DURATION_MS * 0.45, easing: EASE_OUT }),
              withTiming(0, { duration: RETURN_DURATION_MS * 0.55, easing: EASE_OUT })
            )
          )
        );
        hopScale.set(
          withDelay(
            moveAnimation.delayMs,
            withSequence(
              withTiming(1.16, { duration: RETURN_DURATION_MS * 0.4, easing: EASE_OUT }),
              withSpring(1, { duration: RETURN_DURATION_MS * 0.6, dampingRatio: 0.72 })
            )
          )
        );
        scale.set(
          withDelay(
            moveAnimation.delayMs,
            withSpring(stackScale, { duration: RETURN_DURATION_MS, dampingRatio: 0.85 })
          )
        );
        return;
      }

      if (moveAnimation.kind === 'deploy') {
        const liftHeight = Math.round(size * 0.58);
        tx.set(withSpring(targetX, { duration: DEPLOY_DURATION_MS, dampingRatio: 0.78 }));
        ty.set(
          withSpring(targetY, { duration: DEPLOY_DURATION_MS, dampingRatio: 0.78 }, notifyComplete)
        );
        liftY.set(
          withSequence(
            withTiming(-liftHeight, { duration: DEPLOY_DURATION_MS * 0.45, easing: EASE_OUT }),
            withSpring(0, { duration: DEPLOY_DURATION_MS * 0.55, dampingRatio: 0.68 })
          )
        );
        hopScale.set(
          withSequence(
            withTiming(1.22, { duration: DEPLOY_DURATION_MS * 0.45, easing: EASE_OUT }),
            withSpring(1, { duration: DEPLOY_DURATION_MS * 0.55, dampingRatio: 0.7 })
          )
        );
        scale.set(withSpring(stackScale, { duration: DEPLOY_DURATION_MS, dampingRatio: 0.82 }));
        return;
      }

      // Step-by-step track / home-column hop sequence
      const stepCount = moveAnimation.waypoints.length;
      const stepLift = Math.round(size * 0.42);
      const xSteps = moveAnimation.waypoints.map((wp, idx) => {
        const destX = idx === stepCount - 1 ? targetX : wp.x * boardSize - size / 2;
        return withTiming(destX, { duration: STEP_DURATION_MS, easing: EASE_IN_OUT });
      });
      const ySteps = moveAnimation.waypoints.map((wp, idx) => {
        const destY = idx === stepCount - 1 ? targetY : wp.y * boardSize - size / 2;
        const isLast = idx === stepCount - 1;
        return withTiming(
          destY,
          { duration: STEP_DURATION_MS, easing: EASE_IN_OUT },
          isLast ? notifyComplete : undefined
        );
      });
      const liftSteps = moveAnimation.waypoints.flatMap(() => [
        withTiming(-stepLift, { duration: STEP_DURATION_MS * 0.46, easing: EASE_OUT }),
        withTiming(0, { duration: STEP_DURATION_MS * 0.54, easing: EASE_OUT }),
      ]);
      const scaleSteps = moveAnimation.waypoints.flatMap(() => [
        withTiming(1.16, { duration: STEP_DURATION_MS * 0.46, easing: EASE_OUT }),
        withTiming(0.96, { duration: STEP_DURATION_MS * 0.34, easing: EASE_OUT }),
        withTiming(1, { duration: STEP_DURATION_MS * 0.2, easing: EASE_OUT }),
      ]);

      tx.set(withSequence(...xSteps));
      ty.set(withSequence(...ySteps));
      liftY.set(withSequence(...liftSteps));
      hopScale.set(withSequence(...scaleSteps));
      scale.set(
        withDelay(
          Math.max(0, (stepCount - 1) * STEP_DURATION_MS),
          withSpring(stackScale, { duration: 180, dampingRatio: 0.85 })
        )
      );
      return;
    }

    if (moveAnimation === null) {
      lastMoveKeyRef.current = null;
    } else if (moveAnimation.key === lastMoveKeyRef.current && finalSeqId && onMoveComplete) {
      // Repositioning mid-flight (e.g. viewport resize or reduced-motion toggle) cancels the
      // active animation before its completion callback runs, so release the board lock here.
      onMoveComplete(finalSeqId);
    }

    liftY.set(0);
    hopScale.set(1);
    if (reducedMotion) {
      tx.set(withTiming(targetX, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT }));
      ty.set(withTiming(targetY, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT }));
      scale.set(withTiming(stackScale, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT }));
      return;
    }
    tx.set(withSpring(targetX, { duration: 240, dampingRatio: 0.82 }));
    ty.set(withSpring(targetY, { duration: 240, dampingRatio: 0.82 }));
    scale.set(withSpring(stackScale, { duration: 220, dampingRatio: 0.85 }));
  }, [
    centerX,
    centerY,
    boardSize,
    size,
    stackScale,
    reducedMotion,
    moveAnimation,
    onMoveComplete,
    tx,
    ty,
    liftY,
    scale,
    hopScale,
  ]);

  useEffect(() => {
    if (!isSelectable || disabled) {
      cancelAnimation(pulse);
      cancelAnimation(pulseOpacity);
      pulse.set(1);
      pulseOpacity.set(0);
      return;
    }

    if (reducedMotion) {
      cancelAnimation(pulse);
      cancelAnimation(pulseOpacity);
      pulse.set(1.06);
      pulseOpacity.set(0.9);
      return;
    }

    pulseOpacity.set(0.85);
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1.24, { duration: 520, easing: EASE_OUT }),
          withTiming(0.98, { duration: 520, easing: EASE_OUT })
        ),
        -1,
        false
      )
    );

    return () => {
      cancelAnimation(pulse);
      cancelAnimation(pulseOpacity);
    };
  }, [isSelectable, disabled, reducedMotion, pulse, pulseOpacity]);

  const containerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() + liftY.get() },
      { scale: scale.get() * hopScale.get() },
    ],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.get(),
    transform: [{ scale: pulse.get() }],
  }));

  // hitSlop lives inside the scaled Animated.View, so divide by stackScale to preserve ≥44pt on screen.
  const hitSlop = Math.max(0, Math.ceil((44 / Math.max(stackScale, 0.1) - size) / 2));

  return (
    <Animated.View
      style={[
        styles.pawnLayer,
        {
          width: size,
          height: size,
          zIndex: moveAnimation ? 700 + zIndex : zIndex,
        },
        containerStyle,
      ]}
      pointerEvents={isSelectable && !disabled ? 'box-none' : 'none'}
    >
      {isSelectable ? (
        <Animated.View
          pointerEvents="none"
          testID={`legal-ring-${pawnId}`}
          style={[
            styles.legalRing,
            {
              width: size + 8,
              height: size + 8,
              borderRadius: (size + 8) / 2,
              left: -4,
              top: -4,
            },
            ringStyle,
          ]}
        />
      ) : null}

      <Pressable
        role="button"
        aria-label={isSelectable ? `Move ${color} pawn ${pawnId}` : `${color} pawn ${pawnId}`}
        aria-disabled={!isSelectable || disabled}
        disabled={!isSelectable || disabled}
        hitSlop={isSelectable ? hitSlop : 0}
        onPress={() => onPress(pawnId)}
        style={styles.pressable}
        testID={`pawn-${pawnId}`}
      >
        <PawnGraphic color={color} size={size} />
      </Pressable>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  pawnLayer: {
    position: 'absolute',
    left: 0,
    top: 0,
  },
  legalRing: {
    position: 'absolute',
    borderWidth: 3,
    borderColor: colors.legalGlow,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
  },
  pressable: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
