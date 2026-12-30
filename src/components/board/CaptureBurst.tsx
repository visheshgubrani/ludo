import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';

import { colors } from '@/theme/tokens';

export const BURST_DURATION_MS = 380;
export const REDUCED_BURST_DURATION_MS = 120;

export type BurstKind = 'capture' | 'home';

export interface CaptureBurstProps {
  readonly burstKey: number;
  readonly centerX: number;
  readonly centerY: number;
  readonly size: number;
  readonly delayMs: number;
  readonly kind?: BurstKind;
}

const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
const SPARK_ANGLES = [0, 60, 120, 180, 240, 300] as const;

export function CaptureBurst({
  burstKey,
  centerX,
  centerY,
  size,
  delayMs,
  kind = 'capture',
}: CaptureBurstProps) {
  const reducedMotion = useReducedMotion();
  const ringScale = useSharedValue(0.42);
  const ring2Scale = useSharedValue(0.28);
  const opacity = useSharedValue(0);
  const sparkDist = useSharedValue(0);
  const labelY = useSharedValue(6);
  const labelScale = useSharedValue(0.5);

  const isHome = kind === 'home';
  const accent = isHome ? colors.crownGold : colors.captureBurst;
  const label = isHome ? 'HOME!' : 'CUT!';

  useEffect(() => {
    cancelAnimation(ringScale);
    cancelAnimation(ring2Scale);
    cancelAnimation(opacity);
    cancelAnimation(sparkDist);
    cancelAnimation(labelY);
    cancelAnimation(labelScale);

    if (reducedMotion) {
      ringScale.set(1);
      ring2Scale.set(1);
      sparkDist.set(0);
      labelY.set(-8);
      labelScale.set(1);
      opacity.set(
        withDelay(
          delayMs,
          withSequence(
            withTiming(0.85, { duration: 40, easing: EASE_OUT }),
            withTiming(0, { duration: REDUCED_BURST_DURATION_MS, easing: EASE_OUT })
          )
        )
      );
      return () => {
        cancelAnimation(ringScale);
        cancelAnimation(ring2Scale);
        cancelAnimation(opacity);
        cancelAnimation(sparkDist);
        cancelAnimation(labelY);
        cancelAnimation(labelScale);
      };
    }

    ringScale.set(0.42);
    ring2Scale.set(0.28);
    sparkDist.set(0);
    labelY.set(6);
    labelScale.set(0.5);
    opacity.set(0);

    ringScale.set(withDelay(delayMs, withTiming(2.25, { duration: BURST_DURATION_MS, easing: EASE_OUT })));
    ring2Scale.set(withDelay(delayMs + 55, withTiming(1.75, { duration: BURST_DURATION_MS - 55, easing: EASE_OUT })));
    sparkDist.set(withDelay(delayMs, withTiming(size * 0.95, { duration: BURST_DURATION_MS, easing: EASE_OUT })));
    labelY.set(withDelay(delayMs, withTiming(-size * 0.72, { duration: BURST_DURATION_MS + 140, easing: EASE_OUT })));
    labelScale.set(withDelay(delayMs, withSpring(1.08, { duration: 180, dampingRatio: 0.62 })));
    opacity.set(
      withDelay(
        delayMs,
        withSequence(
          withTiming(1, { duration: 45, easing: EASE_OUT }),
          withTiming(0.95, { duration: BURST_DURATION_MS - 100, easing: EASE_OUT }),
          withTiming(0, { duration: 180, easing: EASE_OUT })
        )
      )
    );

    return () => {
      cancelAnimation(ringScale);
      cancelAnimation(ring2Scale);
      cancelAnimation(opacity);
      cancelAnimation(sparkDist);
      cancelAnimation(labelY);
      cancelAnimation(labelScale);
    };
  }, [burstKey, delayMs, reducedMotion, size, ringScale, ring2Scale, opacity, sparkDist, labelY, labelScale]);

  const ringStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ scale: ringScale.get() }],
  }));
  const ring2Style = useAnimatedStyle(() => ({
    opacity: opacity.get() * 0.75,
    transform: [{ scale: ring2Scale.get() }],
  }));
  const sparkContainerStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
  }));
  const labelStyle = useAnimatedStyle(() => ({
    opacity: opacity.get(),
    transform: [{ translateY: labelY.get() }, { scale: labelScale.get() }],
  }));

  return (
    <View
      pointerEvents="none"
      style={[styles.anchor, { left: centerX, top: centerY }]}
    >
      <Animated.View
        testID={isHome ? 'home-burst-ring' : 'capture-burst-ring'}
        style={[
          styles.ring,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            marginLeft: -size / 2,
            marginTop: -size / 2,
            borderColor: accent,
            backgroundColor: isHome ? 'rgba(245, 197, 66, 0.22)' : 'rgba(255, 107, 26, 0.18)',
          },
          ringStyle,
        ]}
      />
      <Animated.View
        style={[
          styles.ringInner,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            marginLeft: -size / 2,
            marginTop: -size / 2,
            borderColor: isHome ? colors.white : colors.crownGold,
          },
          ring2Style,
        ]}
      />
      {!reducedMotion ? (
        <Animated.View style={[styles.sparksWrap, sparkContainerStyle]}>
          {SPARK_ANGLES.map((deg) => (
            <SparkDot key={deg} angleDeg={deg} dist={sparkDist} color={deg % 120 === 0 ? colors.crownGold : accent} />
          ))}
        </Animated.View>
      ) : null}
      <Animated.View
        testID={isHome ? 'home-burst-label' : 'capture-burst-label'}
        style={[styles.labelPill, { backgroundColor: accent }, labelStyle]}
      >
        <Text style={styles.labelText}>{label}</Text>
      </Animated.View>
    </View>
  );
}

function SparkDot({
  angleDeg,
  dist,
  color,
}: {
  readonly angleDeg: number;
  readonly dist: ReturnType<typeof useSharedValue<number>>;
  readonly color: string;
}) {
  const rad = (angleDeg * Math.PI) / 180;
  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: Math.cos(rad) * dist.get() },
      { translateY: Math.sin(rad) * dist.get() },
    ],
  }));
  return <Animated.View style={[styles.spark, { backgroundColor: color }, style]} />;
}

const styles = StyleSheet.create({
  anchor: {
    position: 'absolute',
    width: 0,
    height: 0,
    zIndex: 620,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ring: {
    position: 'absolute',
    borderWidth: 3.5,
  },
  ringInner: {
    position: 'absolute',
    borderWidth: 2,
  },
  sparksWrap: {
    position: 'absolute',
    width: 0,
    height: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  spark: {
    position: 'absolute',
    width: 7,
    height: 7,
    borderRadius: 3.5,
    marginLeft: -3.5,
    marginTop: -3.5,
  },
  labelPill: {
    position: 'absolute',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: colors.white,
    minWidth: 52,
    alignItems: 'center',
  },
  labelText: {
    fontSize: 11,
    fontWeight: '900',
    color: colors.white,
    letterSpacing: 0.6,
  },
});
