import { useEffect } from 'react';
import { StyleSheet } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import { colors } from '@/theme/tokens';

export const BURST_DURATION_MS = 320;
export const REDUCED_BURST_DURATION_MS = 110;

export interface CaptureBurstProps {
  readonly burstKey: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly size: number;
  readonly delayMs: number;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);

export function CaptureBurst({
  burstKey,
  centerX,
  centerY,
  size,
  delayMs,
}: CaptureBurstProps) {
  const reducedMotion = useReducedMotion();
  const scale = useSharedValue(0.45);
  const opacity = useSharedValue(0);

  useEffect(() => {
    cancelAnimation(scale);
    cancelAnimation(opacity);

    if (reducedMotion) {
      scale.set(1);
      opacity.set(
        withDelay(
          delayMs,
          withSequence(
            withTiming(0.65, { duration: 40, easing: EASE_OUT }),
            withTiming(0, { duration: REDUCED_BURST_DURATION_MS, easing: EASE_OUT })
          )
        )
      );
      return () => {
        cancelAnimation(scale);
        cancelAnimation(opacity);
      };
    }

    scale.set(0.45);
    opacity.set(0);
    scale.set(
      withDelay(
        delayMs,
        withTiming(2.15, { duration: BURST_DURATION_MS, easing: EASE_OUT })
      )
    );
    opacity.set(
      withDelay(
        delayMs,
        withSequence(
          withTiming(0.95, { duration: 45, easing: EASE_OUT }),
          withTiming(0, { duration: BURST_DURATION_MS - 45, easing: EASE_OUT })
        )
      )
    );

    return () => {
      cancelAnimation(scale);
      cancelAnimation(opacity);
    };
  }, [burstKey, delayMs, reducedMotion, scale, opacity]);

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: scale.get() }],
  }));

  return (
    <Animated.View
      pointerEvents="none"
      testID="capture-burst-ring"
      style={[
        styles.ring,
        {
          width: size,
          height: size,
          borderRadius: size / 2,
          left: centerX - size / 2,
          top: centerY - size / 2,
        },
        animatedStyle,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    borderWidth: 3.5,
    borderColor: colors.captureBurst,
    backgroundColor: 'rgba(255, 123, 41, 0.16)',
    zIndex: 600,
  },
});
