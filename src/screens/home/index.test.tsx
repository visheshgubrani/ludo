import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import { createMatch } from '@/engine';
import { MATCH_STORAGE_KEY, loadMatchSnapshot, saveMatchSnapshot } from '@/storage/match-storage';

import { HomeScreen } from './index';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

describe('HomeScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('rolls through the engine via TactileDie and persists the post-roll snapshot immediately', async () => {
    const user = userEvent.setup();
    await render(<HomeScreen />);

    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    expect(screen.getByText('Tap die to roll')).toBeOnTheScreen();
    expect(screen.getByTestId('ludo-board-frame')).toBeOnTheScreen();

    await user.press(screen.getByTestId('tactile-die'));

    const persisted = await loadMatchSnapshot();
    expect(persisted).not.toBeNull();
    expect(persisted?.turnCount).toBe(1);
    expect(
      await screen.findByText(`Last roll: ${persisted?.lastRoll} · Turns: 1`)
    ).toBeOnTheScreen();
  });

  it('highlights legal pawns immediately when restored in awaiting_move and moves on tap', async () => {
    const initial = createMatch({
      seed: 1234,
      players: [
        { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Player 2', color: 'yellow', kind: 'human' },
      ],
    });
    const savedAwaitingMove = {
      ...initial,
      phase: 'awaiting_move' as const,
      lastRoll: 6,
      turnCount: 1,
    };
    await saveMatchSnapshot(savedAwaitingMove);

    const user = userEvent.setup();
    await render(<HomeScreen />);

    expect(await screen.findByText('Tap a highlighted pawn')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^legal-ring-/)).toHaveLength(4);
    expect(screen.getByTestId('tactile-die')).toBeDisabled();

    const pawnToMove = savedAwaitingMove.pawns[0].id;
    await user.press(screen.getByTestId(`pawn-${pawnToMove}`));

    const updated = await loadMatchSnapshot();
    expect(updated?.phase).toBe('awaiting_roll');
    expect(updated?.pawns.find((p) => p.id === pawnToMove)?.progress).toBe(0);
    expect(screen.queryAllByTestId(/^legal-ring-/)).toHaveLength(0);
  });

  it('restores a persisted awaiting_roll snapshot when remounted', async () => {
    const initial = createMatch({
      seed: 555,
      players: [
        { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Player 2', color: 'yellow', kind: 'human' },
      ],
    });
    const saved = {
      ...initial,
      turnCount: 3,
      lastRoll: 4,
      currentPlayerIndex: 1,
    };
    await saveMatchSnapshot(saved);

    await render(<HomeScreen />);

    expect(await screen.findByText('Last roll: 4 · Turns: 3')).toBeOnTheScreen();
    expect(screen.getByText('Player 2')).toBeOnTheScreen();
  });

  it('recovers cleanly to a fresh match when stored data is corrupted or skeleton format', async () => {
    await AsyncStorage.setItem(MATCH_STORAGE_KEY, '{not-json');
    await render(<HomeScreen />);
    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    await screen.unmount();

    await AsyncStorage.setItem(
      MATCH_STORAGE_KEY,
      JSON.stringify({ seed: 1, rngState: 2, turnCount: 3, lastRoll: 4 })
    );
    await render(<HomeScreen />);
    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
  });

  it('toggles sound mute and resets match state while clearing storage', async () => {
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await screen.findByText('Turns: 0');

    await user.press(screen.getByRole('button', { name: 'Mute sound' }));
    expect(screen.getByRole('button', { name: 'Unmute sound' })).toBeOnTheScreen();

    await user.press(screen.getByTestId('tactile-die'));
    const persisted = await loadMatchSnapshot();
    expect(persisted?.turnCount).toBe(1);

    await user.press(screen.getByRole('button', { name: 'Reset match' }));
    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    expect(await loadMatchSnapshot()).toBeNull();
  });

  it('ignores a second roll tap while the die animation is still in flight', async () => {
    // Hold the completion callback so the die stays mid-tumble across both taps.
    const springSpy = jest
      .spyOn(Reanimated, 'withSpring')
      .mockImplementation((value) => value);

    await render(<HomeScreen />);
    await screen.findByText('Turns: 0');
    const die = screen.getByTestId('tactile-die');

    await fireEvent.press(die);
    await fireEvent.press(die);

    const persisted = await loadMatchSnapshot();
    expect(persisted?.turnCount).toBe(1);
    expect(springSpy).toHaveBeenCalled();
  });
});
