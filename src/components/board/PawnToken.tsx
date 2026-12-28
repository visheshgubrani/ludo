import { memo, useEffect } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import Svg, { Circle, Ellipse, Path } from 'react-native-svg';

import type { PlayerColor } from '@/engine';
import { colors, playerPalette } from '@/theme/tokens';

export interface PawnTokenProps {
  readonly pawnId: string;
  readonly color: PlayerColor;
  readonly centerX: number;
  readonly centerY: number;
  readonly size: number;
  readonly stackScale: number;
  readonly zIndex: number;
  readonly isSelectable: boolean;
  readonly disabled?: boolean;
  readonly onPress: (pawnId: string) => void;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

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
  size,
  stackScale,
  zIndex,
  isSelectable,
  disabled = false,
  onPress,
}: PawnTokenProps) {
  const reducedMotion = useReducedMotion();
  const tx = useSharedValue(centerX - size / 2);
  const ty = useSharedValue(centerY - size / 2);
  const scale = useSharedValue(stackScale);
  const pulse = useSharedValue(1);
  const pulseOpacity = useSharedValue(isSelectable ? 0.85 : 0);

  useEffect(() => {
    const targetX = centerX - size / 2;
    const targetY = centerY - size / 2;
    if (reducedMotion) {
      tx.set(withTiming(targetX, { duration: 100, easing: EASE_OUT }));
      ty.set(withTiming(targetY, { duration: 100, easing: EASE_OUT }));
      scale.set(withTiming(stackScale, { duration: 100, easing: EASE_OUT }));
      return;
    }
    tx.set(withSpring(targetX, { duration: 240, dampingRatio: 0.82 }));
    ty.set(withSpring(targetY, { duration: 240, dampingRatio: 0.82 }));
    scale.set(withSpring(stackScale, { duration: 220, dampingRatio: 0.85 }));
  }, [centerX, centerY, size, stackScale, reducedMotion, tx, ty, scale]);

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
      { translateY: ty.get() },
      { scale: scale.get() },
    ],
  }));

  const ringStyle = useAnimatedStyle(() => ({
    opacity: pulseOpacity.get(),
    transform: [{ scale: pulse.get() }],
  }));

  const hitSlop = Math.max(0, Math.ceil((44 - size * stackScale) / 2));

  return (
    <Animated.View
      style={[
        styles.pawnLayer,
        {
          width: size,
          height: size,
          zIndex,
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
