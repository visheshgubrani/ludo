import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { FINISH_PROGRESS, createMatch, type MatchState } from '@/engine';
import { MATCH_STORAGE_KEY, loadMatchSnapshot, saveMatchSnapshot } from '@/storage/match-storage';

import { LobbyScreen, resetLobbyAutoResumeForTests } from './index';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: { skipAutoResume?: string } = {};

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
  useLocalSearchParams: () => mockParams,
}));

function makeSavedMatch(phase: MatchState['phase'] = 'awaiting_roll'): MatchState {
  const base = createMatch({
    seed: 123,
    players: [
      { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
    ],
  });
  if (phase === 'finished') {
    return {
      ...base,
      phase: 'finished',
      turnCount: 32,
      rankings: ['p1', 'p2'],
      pawns: base.pawns.map((p) => (p.playerId === 'p1' ? { ...p, progress: FINISH_PROGRESS } : p)),
    };
  }
  return { ...base, turnCount: 5 };
}

describe('LobbyScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetLobbyAutoResumeForTests();
    mockPush.mockClear();
    mockReplace.mockClear();
    mockParams = {};
  });

  it('auto-resumes directly to /match on cold launch with an unfinished snapshot', async () => {
    await saveMatchSnapshot(makeSavedMatch('awaiting_roll'));

    await render(<LobbyScreen />);

    expect(mockReplace).toHaveBeenCalledWith('/match');
    expect(screen.queryByText('New Match')).toBeNull();
  });

  it('renders Lobby without redirecting on finished, empty, or corrupted snapshots', async () => {
    await saveMatchSnapshot(makeSavedMatch('finished'));
    await render(<LobbyScreen />);
    expect(await screen.findByText('New Match')).toBeOnTheScreen();
    expect(screen.queryByTestId('resume-match-card')).toBeNull();
    expect(mockReplace).not.toHaveBeenCalled();

    await screen.unmount();
    resetLobbyAutoResumeForTests();
    await AsyncStorage.setItem(MATCH_STORAGE_KEY, '{bad-json');
    await render(<LobbyScreen />);
    expect(await screen.findByText('New Match')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('shows Resume Match card when returning with skipAutoResume and handles Resume/Discard', async () => {
    mockParams = { skipAutoResume: '1' };
    await saveMatchSnapshot(makeSavedMatch('awaiting_roll'));

    const user = userEvent.setup();
    await render(<LobbyScreen />);

    expect(await screen.findByTestId('resume-match-card')).toBeOnTheScreen();
    expect(screen.getByText('Turn: Alice')).toBeOnTheScreen();
    expect(mockReplace).not.toHaveBeenCalled();

    await user.press(screen.getByRole('button', { name: 'Resume match' }));
    expect(mockReplace).toHaveBeenCalledWith('/match');

    await user.press(screen.getByRole('button', { name: 'Discard saved match' }));
    expect(await loadMatchSnapshot()).toBeNull();
    expect(screen.queryByTestId('resume-match-card')).toBeNull();
  });

  it('switches 2P/3P/4P seats, enforces at least 1 human seat, and swaps untouched default names', async () => {
    const user = userEvent.setup();
    await render(<LobbyScreen />);
    await screen.findByText('New Match');

    // Default 2P: Seat 1 Human (only human -> toggle disabled), Seat 2 CPU
    expect(screen.getByRole('button', { name: 'Set player 1 to CPU' })).toBeDisabled();
    expect(screen.getByText('At least 1 human player is required')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: '4 players' }));
    expect(screen.getByTestId('lobby-seat-3')).toBeOnTheScreen();

    // Toggle Seat 2 from CPU to Human -> untouched default swaps to Player 2
    await user.press(screen.getByRole('button', { name: 'Set player 2 to Human' }));
    expect(screen.getByLabelText('Player 2 name').props.value).toBe('Player 2');

    // Settings navigation
    await user.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(mockPush).toHaveBeenCalledWith('/settings');
  });

  it('falls back to default name for blank input and guards Start Match against double taps', async () => {
    await render(<LobbyScreen />);
    await screen.findByText('New Match');

    await fireEvent.changeText(screen.getByLabelText('Player 1 name'), '   ');
    await fireEvent.changeText(screen.getByLabelText('Player 2 name'), 'Mira');

    const startButton = screen.getByRole('button', { name: 'Start Match' });
    await fireEvent.press(startButton);
    await fireEvent.press(startButton);

    const saved = await loadMatchSnapshot();
    expect(saved).not.toBeNull();
    expect(saved?.players.map((p) => p.name)).toEqual(['Player 1', 'Mira']);
    expect(saved?.players.map((p) => p.color)).toEqual(['red', 'yellow']);
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/match');
  });
});
