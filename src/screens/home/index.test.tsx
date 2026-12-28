import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { MATCH_STORAGE_KEY, loadMatchSnapshot } from '@/storage/match-storage';

import { HomeScreen } from './index';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light' },
}));

describe('HomeScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it('rolls the die through the engine and persists the snapshot', async () => {
    const user = userEvent.setup();
    await render(<HomeScreen />);

    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    expect(screen.getByText('Tap Roll to start')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Roll die' }));

    expect(await screen.findByText('Turns: 1')).toBeOnTheScreen();
    const persisted = await loadMatchSnapshot();
    expect(persisted).not.toBeNull();
    expect(persisted?.turnCount).toBe(1);
    expect(screen.getByText(`Last roll: ${persisted?.lastRoll}`)).toBeOnTheScreen();
  });

  it('restores the persisted roll state when remounted', async () => {
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await screen.findByText('Turns: 0');
    await user.press(screen.getByRole('button', { name: 'Roll die' }));
    const saved = await loadMatchSnapshot();
    await screen.unmount();

    await render(<HomeScreen />);

    expect(await screen.findByText(`Last roll: ${saved?.lastRoll}`)).toBeOnTheScreen();
    expect(screen.getByText('Turns: 1')).toBeOnTheScreen();
  });

  it('recovers cleanly to a fresh match when stored data is corrupted', async () => {
    await AsyncStorage.setItem(MATCH_STORAGE_KEY, '{not-json');

    await render(<HomeScreen />);

    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    expect(screen.getByText('Tap Roll to start')).toBeOnTheScreen();
  });

  it('recovers cleanly to a fresh match when stored data is an earlier skeleton snapshot', async () => {
    await AsyncStorage.setItem(
      MATCH_STORAGE_KEY,
      JSON.stringify({ seed: 1, rngState: 2, turnCount: 3, lastRoll: 4 })
    );

    await render(<HomeScreen />);

    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    expect(screen.getByText('Tap Roll to start')).toBeOnTheScreen();
  });

  it('resets state and clears stored snapshot on Reset', async () => {
    const user = userEvent.setup();
    await render(<HomeScreen />);
    await screen.findByText('Turns: 0');
    await user.press(screen.getByRole('button', { name: 'Roll die' }));
    await screen.findByText('Turns: 1');

    await user.press(screen.getByRole('button', { name: 'Reset match' }));

    expect(await screen.findByText('Turns: 0')).toBeOnTheScreen();
    expect(await loadMatchSnapshot()).toBeNull();
  });

  it('advances both turns when Roll is tapped twice before re-render', async () => {
    await render(<HomeScreen />);
    await screen.findByText('Turns: 0');
    const rollButton = screen.getByRole('button', { name: 'Roll die' });

    // Fire both presses concurrently so both handlers run before React re-renders.
    await Promise.all([fireEvent.press(rollButton), fireEvent.press(rollButton)]);

    expect(await screen.findByText('Turns: 2')).toBeOnTheScreen();
    const persisted = await loadMatchSnapshot();
    expect(persisted?.turnCount).toBe(2);
  });
});
