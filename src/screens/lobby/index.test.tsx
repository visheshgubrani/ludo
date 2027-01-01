import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { FINISH_PROGRESS, createMatch, type MatchState } from '@/engine';
import * as matchStorage from '@/storage/match-storage';
import {
  MATCH_STORAGE_KEY,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from '@/storage/match-storage';
import * as roomSessionStorage from '@/storage/room-session-storage';
import {
  loadRoomSession,
  saveRoomSession,
  type StoredRoomSession,
} from '@/storage/room-session-storage';
import * as roomApi from '@/state/room-api';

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

const savedOnlineSession: StoredRoomSession = {
  version: 1,
  code: 'ABCD23',
  playerId: 'p1',
  sessionToken: 'secret-token-value',
  nickname: 'Alice',
};

describe('LobbyScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetLobbyAutoResumeForTests();
    mockPush.mockClear();
    mockReplace.mockClear();
    mockParams = {};
    jest.restoreAllMocks();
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

  it('prefers saved online room over local match on cold launch and shows Rejoin Room card on skipAutoResume', async () => {
    await saveRoomSession(savedOnlineSession);
    await saveMatchSnapshot(makeSavedMatch('awaiting_roll'));

    await render(<LobbyScreen />);
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/room/[code]',
      params: { code: 'ABCD23' },
    });

    await screen.unmount();
    mockReplace.mockClear();
    resetLobbyAutoResumeForTests();
    mockParams = { skipAutoResume: '1' };

    const user = userEvent.setup();
    await render(<LobbyScreen />);
    expect(await screen.findByTestId('rejoin-room-card')).toBeOnTheScreen();
    expect(screen.getByTestId('resume-match-card')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Rejoin room' }));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/room/[code]',
      params: { code: 'ABCD23' },
    });

    await user.press(screen.getByRole('button', { name: 'Dismiss saved room' }));
    expect(await loadRoomSession()).toBeNull();
    expect(screen.queryByTestId('rejoin-room-card')).toBeNull();
  });

  it('keeps Resume and Rejoin cards when clearing saved storage fails', async () => {
    mockParams = { skipAutoResume: '1' };
    await saveRoomSession(savedOnlineSession);
    await saveMatchSnapshot(makeSavedMatch('awaiting_roll'));
    jest.spyOn(matchStorage, 'clearMatchSnapshot').mockRejectedValueOnce(new Error('disk full'));
    jest
      .spyOn(roomSessionStorage, 'clearRoomSession')
      .mockRejectedValueOnce(new Error('disk full'));

    const user = userEvent.setup();
    await render(<LobbyScreen />);

    expect(await screen.findByTestId('resume-match-card')).toBeOnTheScreen();
    expect(screen.getByTestId('rejoin-room-card')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Discard saved match' }));
    expect(screen.getByTestId('resume-match-card')).toBeOnTheScreen();
    expect(await loadMatchSnapshot()).not.toBeNull();

    await user.press(screen.getByRole('button', { name: 'Dismiss saved room' }));
    expect(screen.getByTestId('rejoin-room-card')).toBeOnTheScreen();
    expect(await loadRoomSession()).not.toBeNull();
  });

  it('validates Online mode inputs, surfaces API errors, guards double submit, and saves session without token in params', async () => {
    let resolveCreate!: (value: Awaited<ReturnType<typeof roomApi.createOnlineRoom>>) => void;
    const createSpy = jest.spyOn(roomApi, 'createOnlineRoom').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        })
    );
    const joinSpy = jest.spyOn(roomApi, 'joinOnlineRoom').mockResolvedValue({
      ok: false,
      code: 'ROOM_FULL',
      message: 'This room is already full.',
    });

    const user = userEvent.setup();
    await render(<LobbyScreen />);
    await screen.findByText('New Match');

    await user.press(screen.getByRole('button', { name: 'Online mode' }));
    expect(screen.getByTestId('online-setup-card')).toBeOnTheScreen();

    // Missing nickname shows inline error.
    await user.press(screen.getByRole('button', { name: 'Create Room' }));
    expect(screen.getByText('Enter a nickname (1–20 characters).')).toBeOnTheScreen();
    expect(createSpy).not.toHaveBeenCalled();

    // Invalid room code shows inline error.
    await fireEvent.changeText(screen.getByLabelText('Online nickname'), 'Mira');
    await fireEvent.changeText(screen.getByLabelText('Room code'), 'BAD');
    await user.press(screen.getByRole('button', { name: 'Join Room' }));
    expect(screen.getByText('Enter a valid 6-character room code.')).toBeOnTheScreen();
    expect(joinSpy).not.toHaveBeenCalled();

    // Server error renders inline.
    await fireEvent.changeText(screen.getByLabelText('Room code'), 'ABCD23');
    await user.press(screen.getByRole('button', { name: 'Join Room' }));
    expect(await screen.findByText('This room is already full.')).toBeOnTheScreen();

    // Pasted room code with separator is accepted without truncating to 6 raw chars.
    const codeInput = screen.getByLabelText('Room code');
    expect(codeInput.props.maxLength).toBeGreaterThan(6);
    await fireEvent.changeText(codeInput, 'ab-cd 23');
    expect(codeInput.props.value).toBe('ABCD23');

    // Create Room saves session and routes without sessionToken in params.
    await user.press(screen.getByRole('button', { name: 'Online 3 players' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create Room' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Create Room' }));
    expect(createSpy).toHaveBeenCalledTimes(1);

    resolveCreate({
      ok: true,
      value: {
        code: 'EFGH45',
        playerId: 'p1',
        sessionToken: 'super-secret-tok',
        room: {
          code: 'EFGH45',
          status: 'lobby',
          maxPlayers: 3,
          variantId: 'classic',
          pacingMode: 'classic',
          hostPlayerId: 'p1',
          seq: 1,
          promptDeadlineMs: null,
          seats: [],
        },
      },
    });

    await screen.findByText('Online Room');
    const saved = await loadRoomSession();
    expect(saved?.code).toBe('EFGH45');
    expect(saved?.sessionToken).toBe('super-secret-tok');
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/room/[code]',
      params: { code: 'EFGH45' },
    });
  });

  it('lets users select Truth or Dare in local and online setup and shows badge on Resume card', async () => {
    const savedTod = createMatch({
      seed: 9,
      variantId: 'truth-or-dare',
      pacingMode: 'balanced',
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    await saveMatchSnapshot(savedTod);
    mockParams = { skipAutoResume: '1' };

    const user = userEvent.setup();
    await render(<LobbyScreen />);

    expect(await screen.findByTestId('resume-variant-badge')).toHaveTextContent('Truth or Dare');
    expect(screen.getByTestId('resume-pace-badge')).toHaveTextContent('Balanced');

    await user.press(screen.getByRole('button', { name: 'Local variant Truth or Dare' }));
    await user.press(screen.getByRole('button', { name: 'Local pace Classic' }));
    await user.press(screen.getByRole('button', { name: 'Start Match' }));
    const createdLocal = await loadMatchSnapshot();
    expect(createdLocal?.variantId).toBe('truth-or-dare');
    expect(createdLocal?.pacingMode).toBe('classic');
    expect(mockReplace).toHaveBeenCalledWith('/match');

    await screen.unmount();
    const createSpy = jest.spyOn(roomApi, 'createOnlineRoom').mockResolvedValueOnce({
      ok: true,
      value: {
        code: 'GHJK67',
        playerId: 'p1',
        sessionToken: 'tok-tod-test',
        room: {
          code: 'GHJK67',
          status: 'lobby',
          maxPlayers: 2,
          variantId: 'truth-or-dare',
          pacingMode: 'balanced',
          hostPlayerId: 'p1',
          seq: 1,
          promptDeadlineMs: null,
          seats: [],
        },
      },
    });
    await render(<LobbyScreen />);
    await user.press(await screen.findByRole('button', { name: 'Online mode' }));
    await user.type(screen.getByLabelText('Online nickname'), 'Sam');
    await user.press(screen.getByRole('button', { name: 'Online variant Truth or Dare' }));
    await user.press(screen.getByRole('button', { name: 'Create Room' }));

    expect(createSpy).toHaveBeenCalledWith({
      nickname: 'Sam',
      maxPlayers: 2,
      variantId: 'truth-or-dare',
      pacingMode: 'balanced',
    });
  });
});
