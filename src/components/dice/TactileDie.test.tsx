import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import { colors } from '@/theme/tokens';

import { DIE_TUMBLE_DURATION_MS, REDUCED_DIE_DURATION_MS, TactileDie } from './TactileDie';

describe('TactileDie', () => {
  beforeEach(() => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('calls onRoll when enabled and ignores taps when disabled or rolling', async () => {
    const onRoll = jest.fn();
    const { rerender } = await render(
      <TactileDie value={null} accentColor={colors.red} playerName="Player 1" onRoll={onRoll} />
    );

    const die = screen.getByRole('button', { name: 'Roll die for Player 1' });
    await fireEvent.press(die);
    expect(onRoll).toHaveBeenCalledTimes(1);

    await rerender(
      <TactileDie
        value={4}
        accentColor={colors.red}
        playerName="Player 1"
        rolling
        onRoll={onRoll}
      />
    );
    await fireEvent.press(screen.getByTestId('tactile-die'));
    expect(onRoll).toHaveBeenCalledTimes(1);

    await rerender(
      <TactileDie
        value={4}
        accentColor={colors.red}
        playerName="Player 1"
        disabled
        onRoll={onRoll}
      />
    );
    await fireEvent.press(screen.getByTestId('tactile-die'));
    expect(onRoll).toHaveBeenCalledTimes(1);
  });

  it('runs a tumble animation on roll and settles with onRollAnimationEnd once', async () => {
    const timingSpy = jest.spyOn(Reanimated, 'withTiming');
    const springSpy = jest.spyOn(Reanimated, 'withSpring');
    const onEnd = jest.fn();

    await render(
      <TactileDie
        value={6}
        accentColor={colors.yellow}
        rolling
        rollNonce={1}
        playerName="Player 2"
        onRoll={jest.fn()}
        onRollAnimationEnd={onEnd}
      />
    );

    expect(screen.getByLabelText("Die shows 6, Player 2's turn")).toBeDisabled();
    expect(timingSpy).toHaveBeenCalledWith(
      -18,
      expect.objectContaining({ duration: DIE_TUMBLE_DURATION_MS * 0.36 })
    );
    expect(springSpy).toHaveBeenCalledWith(1, expect.anything(), expect.any(Function));
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('drops rotation and vertical bounce under reduced motion', async () => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(true);
    const timingSpy = jest.spyOn(Reanimated, 'withTiming');
    const onEnd = jest.fn();

    await render(
      <TactileDie
        value={3}
        accentColor={colors.red}
        rolling
        rollNonce={2}
        onRoll={jest.fn()}
        onRollAnimationEnd={onEnd}
      />
    );

    expect(timingSpy).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ duration: REDUCED_DIE_DURATION_MS - 40 }),
      expect.any(Function)
    );
    expect(timingSpy).not.toHaveBeenCalledWith(-18, expect.anything());
    expect(onEnd).toHaveBeenCalledTimes(1);
  });

  it('cancels motion and resets transforms when rolling turns false mid-tumble', async () => {
    const cancelSpy = jest.mocked(Reanimated.cancelAnimation);
    const sharedValueSlots: { get: () => number; value: number }[] = [];
    const origUseSharedValue = Reanimated.useSharedValue;
    let renderCall = 0;
    jest.spyOn(Reanimated, 'useSharedValue').mockImplementation((initial) => {
      const sv = origUseSharedValue(initial) as unknown as {
        get: () => number;
        set: (next: unknown) => void;
        value: number;
      };
      const slot = renderCall % 7;
      renderCall += 1;
      sharedValueSlots[slot] = sv;
      return sv as unknown as ReturnType<typeof Reanimated.useSharedValue>;
    });

    // Simulate an animation interrupted mid-tumble before reaching its final keyframe.
    jest.spyOn(Reanimated, 'withSequence').mockImplementation((first) => first);

    const { rerender } = await render(
      <TactileDie
        value={5}
        accentColor={colors.red}
        rolling
        rollNonce={3}
        onRoll={jest.fn()}
      />
    );

    expect(sharedValueSlots.map((sv) => sv.get())).not.toEqual([0, 0, 0, 1, 1, 1, 0]);
    cancelSpy.mockClear();

    await rerender(
      <TactileDie
        value={5}
        accentColor={colors.red}
        rolling={false}
        rollNonce={3}
        onRoll={jest.fn()}
      />
    );

    expect(cancelSpy).toHaveBeenCalled();
    expect(sharedValueSlots.map((sv) => sv.get())).toEqual([0, 0, 0, 1, 1, 1, 0]);
  });

  it('shows triple-6 streak pips, compact sizing, and cleans up face-cycling interval on unmount', async () => {
    jest.useFakeTimers();
    const clearSpy = jest.spyOn(globalThis, 'clearInterval');
    try {
      const { rerender, unmount } = await render(
        <TactileDie
          value={6}
          accentColor={colors.red}
          consecutiveSixes={2}
          compact
          rolling
          rollNonce={7}
          onRoll={jest.fn()}
        />
      );
      expect(screen.getByTestId('die-streak-pips')).toBeTruthy();
      expect(screen.getByTestId('die-six-flare')).toBeTruthy();

      await rerender(
        <TactileDie
          value={6}
          accentColor={colors.red}
          consecutiveSixes={0}
          compact
          rolling={false}
          rollNonce={7}
          onRoll={jest.fn()}
        />
      );
      expect(screen.queryByTestId('die-streak-pips')).toBeNull();
      expect(clearSpy).toHaveBeenCalled();
      await unmount();
    } finally {
      clearSpy.mockRestore();
      jest.useRealTimers();
    }
  });

  it('cycles away from the authoritative face on roll start and only flares on roll settle', async () => {
    const timingSpy = jest.spyOn(Reanimated, 'withTiming');
    const { rerender } = await render(
      <TactileDie
        value={6}
        accentColor={colors.red}
        rolling={false}
        rollNonce={0}
        onRoll={jest.fn()}
      />
    );
    expect(timingSpy).not.toHaveBeenCalledWith(0.95, expect.anything());

    timingSpy.mockClear();
    jest.spyOn(Math, 'random').mockReturnValue(0);
    await rerender(
      <TactileDie
        value={6}
        accentColor={colors.red}
        rolling
        rollNonce={1}
        onRoll={jest.fn()}
      />
    );
    // nextCycledFace(6) with random=0 picks offset 1 -> face 1, not authoritative 6.
    expect(screen.getAllByTestId('die-pip')).toHaveLength(1);

    await rerender(
      <TactileDie
        value={6}
        accentColor={colors.red}
        rolling={false}
        rollNonce={1}
        onRoll={jest.fn()}
      />
    );
    expect(timingSpy).toHaveBeenCalledWith(0.95, expect.anything());
  });
});
