import { Fragment, useEffect, useRef } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import type { PlayerColor } from '@/engine';
import { colors } from '@/theme/tokens';

import {
  DEPLOY_DURATION_MS,
  EASE_OUT,
  type PawnMoveAnimation,
  type PawnMoveKind,
  REDUCED_MOVE_DURATION_MS,
  RETURN_DURATION_MS,
  STEP_DURATION_MS,
  runPawnMoveAnimation,
} from './pawn-animations';
import { PawnGraphic } from './PawnGraphic';

export {
  DEPLOY_DURATION_MS,
  REDUCED_MOVE_DURATION_MS,
  RETURN_DURATION_MS,
  STEP_DURATION_MS,
};
export type { PawnMoveAnimation, PawnMoveKind };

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
  const hopScaleX = useSharedValue(1);
  const hopScaleY = useSharedValue(1);
  const selectBob = useSharedValue(0);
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
      runPawnMoveAnimation({
        values: { tx, ty, liftY, scale, hopScaleX, hopScaleY },
        moveAnimation,
        targetX,
        targetY,
        boardSize,
        size,
        stackScale,
        reducedMotion,
        onMoveComplete,
      });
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
    hopScaleX.set(1);
    hopScaleY.set(1);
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
    hopScaleX,
    hopScaleY,
  ]);

  useEffect(() => {
    if (!isSelectable || disabled) {
      cancelAnimation(pulse);
      cancelAnimation(pulseOpacity);
      cancelAnimation(selectBob);
      pulse.set(1);
      pulseOpacity.set(0);
      selectBob.set(0);
      return;
    }

    if (reducedMotion) {
      cancelAnimation(pulse);
      cancelAnimation(pulseOpacity);
      cancelAnimation(selectBob);
      pulse.set(1.06);
      pulseOpacity.set(0.9);
      selectBob.set(0);
      return;
    }

    pulseOpacity.set(0.88);
    pulse.set(
      withRepeat(
        withSequence(
          withTiming(1.26, { duration: 500, easing: EASE_OUT }),
          withTiming(0.96, { duration: 500, easing: EASE_OUT })
        ),
        -1,
        false
      )
    );
    selectBob.set(
      withRepeat(
        withSequence(
          withTiming(-3.2, { duration: 480, easing: EASE_OUT }),
          withTiming(0, { duration: 480, easing: EASE_OUT })
        ),
        -1,
        false
      )
    );

    return () => {
      cancelAnimation(pulse);
      cancelAnimation(pulseOpacity);
      cancelAnimation(selectBob);
    };
  }, [isSelectable, disabled, reducedMotion, pulse, pulseOpacity, selectBob]);

  // Grounded contact shadow stays anchored to the tile surface and shrinks/fades as the pin lifts.
  const shadowStyle = useAnimatedStyle(() => {
    const height = Math.max(0, -(liftY.get() + selectBob.get()));
    const factor = Math.min(1, height / Math.max(1, size * 0.55));
    return {
      opacity: 0.34 - factor * 0.18,
      transform: [
        { translateX: tx.get() },
        { translateY: ty.get() },
        { scale: scale.get() * (1 - factor * 0.28) },
      ],
    };
  });

  const containerStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.get() },
      { translateY: ty.get() + liftY.get() + selectBob.get() },
      { scaleX: scale.get() * hopScaleX.get() },
      { scaleY: scale.get() * hopScaleY.get() },
    ],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.get(),
    transform: [{ scale: pulse.get() }],
  }));

  // hitSlop lives inside the scaled Animated.View, so divide by stackScale to preserve ≥44pt on screen.
  const hitSlop = Math.max(0, Math.ceil((44 / Math.max(stackScale, 0.1) - size) / 2));
  const shadowW = Math.round(size * 0.64);
  const shadowH = Math.round(size * 0.26);

  return (
    <Fragment>
      <Animated.View
        pointerEvents="none"
        testID={`shadow-${pawnId}`}
        style={[
          styles.shadowLayer,
          {
            width: shadowW,
            height: shadowH,
            borderRadius: shadowH / 2,
            left: (size - shadowW) / 2,
            top: Math.round(size * 0.72),
            zIndex: moveAnimation ? 690 + zIndex : Math.max(1, zIndex - 1),
          },
          shadowStyle,
        ]}
      />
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
    </Fragment>
  );
}

const styles = StyleSheet.create({
  shadowLayer: {
    position: 'absolute',
    backgroundColor: colors.shadowSoft,
  },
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
