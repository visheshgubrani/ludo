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
      -16,
      expect.objectContaining({ duration: DIE_TUMBLE_DURATION_MS * 0.35 })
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
    expect(timingSpy).not.toHaveBeenCalledWith(-16, expect.anything());
    expect(onEnd).toHaveBeenCalledTimes(1);
  });
});
