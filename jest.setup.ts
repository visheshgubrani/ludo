jest.mock(
  '@react-native-async-storage/async-storage',
  () => require('@react-native-async-storage/async-storage/jest/async-storage-mock')
);

jest.mock('react-native-reanimated', () => {
  const View = require('react-native').View;
  return {
    __esModule: true,
    default: {
      View,
    },
    useSharedValue: (initial: number) => ({
      get: () => initial,
      set: (next: number | ((v: number) => number)) => {
        if (typeof next === 'function') {
          next(initial);
        }
      },
      value: initial,
    }),
    useAnimatedStyle: (fn: () => object) => fn(),
    useReducedMotion: () => false,
    withTiming: (value: number) => value,
    withSpring: (value: number) => value,
    withSequence: (...values: number[]) => values[values.length - 1],
    Easing: {
      bezier: () => (t: number) => t,
    },
  };
});
