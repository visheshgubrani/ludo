jest.mock(
  '@react-native-async-storage/async-storage',
  () => require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => unknown, ...args: unknown[]) => {
    fn(...args);
  },
}));

jest.mock('expo-audio', () => ({
  setAudioModeAsync: jest.fn().mockResolvedValue(undefined),
  createAudioPlayer: jest.fn(() => ({
    play: jest.fn(),
    seekTo: jest.fn().mockResolvedValue(undefined),
    release: jest.fn(),
  })),
}));

jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');

  return {
    __esModule: true,
    default: {
      View,
    },
    useSharedValue: (initial: unknown) => {
      const ref = React.useRef(null);
      if (ref.current === null) {
        ref.current = { current: initial };
      }
      return {
        get: () => ref.current.current,
        set: (next: unknown) => {
          ref.current.current =
            typeof next === 'function' ? next(ref.current.current) : next;
        },
        get value() {
          return ref.current.current;
        },
        set value(next: unknown) {
          ref.current.current = next;
        },
      };
    },
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: jest.fn(() => false),
    withTiming: (
      value: unknown,
      _config?: unknown,
      callback?: (finished?: boolean) => void
    ) => {
      callback?.(true);
      return value;
    },
    withSpring: (
      value: unknown,
      _config?: unknown,
      callback?: (finished?: boolean) => void
    ) => {
      callback?.(true);
      return value;
    },
    withDelay: (_delay: number, value: unknown) => value,
    withRepeat: (value: unknown) => value,
    withSequence: (...values: unknown[]) => values[values.length - 1],
    cancelAnimation: jest.fn(),
    ReduceMotion: {
      System: 'system',
      Always: 'always',
      Never: 'never',
    },
    Easing: {
      bezier: () => (t: number) => t,
      linear: (t: number) => t,
    },
  };
});
