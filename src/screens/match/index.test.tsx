import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, fireEvent, render, screen, userEvent } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import { FINISH_PROGRESS, createMatch, rollDice, type MatchState } from '@/engine';
import { CPU_DELAYS_MS } from '@/state/match-controller';
import { SettingsProvider } from '@/state/settings-context';
import { loadMatchSnapshot, saveMatchSnapshot } from '@/storage/match-storage';

import { MatchScreen } from './index';

const mockPush = jest.fn();
const mockReplace = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    replace: mockReplace,
  }),
}));

jest.mock('expo-router/react-navigation', () => ({
  useIsFocused: () => true,
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

function make2pMatch(seed = 1234, p2Kind: 'human' | 'cpu' = 'human'): MatchState {
  return createMatch({
    seed,
    players: [
      { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
      { id: 'p2', name: p2Kind === 'cpu' ? 'CPU 2' : 'Player 2', color: 'yellow', kind: p2Kind },
    ],
  });
}

async function renderMatchScreen() {
  return render(
    <SettingsProvider>
      <MatchScreen />
    </SettingsProvider>
  );
}

describe('MatchScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
    mockPush.mockClear();
    mockReplace.mockClear();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('redirects back to lobby when no saved match exists', async () => {
    await renderMatchScreen();
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  it('restores a v1 awaiting_move snapshot, highlights legal pawns, and moves on tap', async () => {
    const initial = make2pMatch(1234);
    const savedAwaitingMove: MatchState = {
      ...initial,
      phase: 'awaiting_move',
      lastRoll: 6,
      turnCount: 1,
    };
    await saveMatchSnapshot(savedAwaitingMove);

    const user = userEvent.setup();
    await renderMatchScreen();

    expect(await screen.findByText('Tap a highlighted pawn')).toBeOnTheScreen();
    expect(screen.getAllByTestId(/^legal-ring-/)).toHaveLength(4);
    expect(screen.getByTestId('tactile-die')).toBeDisabled();

    const pawnId = savedAwaitingMove.pawns[0].id;
    await user.press(screen.getByTestId(`pawn-${pawnId}`));

    const updated = await loadMatchSnapshot();
    expect(updated?.phase).toBe('awaiting_roll');
    expect(updated?.pawns.find((p) => p.id === pawnId)?.progress).toBe(0);
  });

  it('keeps die and board disabled on awaiting_prompt snapshots', async () => {
    const saved: MatchState = {
      ...make2pMatch(99),
      phase: 'awaiting_prompt',
      lastRoll: 5,
      turnCount: 4,
      pendingPrompt: {
        id: 'prompt-1',
        type: 'truth_or_dare',
        actorPlayerId: 'p1',
        targetPlayerId: 'p2',
        payload: {},
      },
      pendingTurn: {
        nextPlayerIndex: 1,
        nextPhase: 'awaiting_roll',
        consecutiveSixes: 0,
        bonusRollReason: null,
      },
    };
    await saveMatchSnapshot(saved);

    await renderMatchScreen();

    expect(await screen.findByText('Paused for challenge')).toBeOnTheScreen();
    expect(screen.getByTestId('tactile-die')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('tactile-die'));
    expect((await loadMatchSnapshot())?.turnCount).toBe(4);
  });

  it('renders 4-player HUD chips and routes Lobby/Settings buttons cleanly', async () => {
    const fourPlayer = createMatch({
      seed: 777,
      players: [
        { id: 'p1', name: 'Red', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Green', color: 'green', kind: 'human' },
        { id: 'p3', name: 'Yellow', color: 'yellow', kind: 'human' },
        { id: 'p4', name: 'Blue', color: 'blue', kind: 'cpu' },
      ],
    });
    await saveMatchSnapshot(fourPlayer);

    const user = userEvent.setup();
    await renderMatchScreen();

    expect(await screen.findByTestId('hud-player-p4')).toBeOnTheScreen();
    expect(screen.getByTestId('hud-player-p1')).toBeSelected();

    await user.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(mockPush).toHaveBeenCalledWith('/settings');

    await user.press(screen.getByRole('button', { name: 'Back to lobby' }));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/',
      params: { skipAutoResume: '1' },
    });
  });

  it('shows PodiumModal on finished matches and supports Play Again and Back to Lobby', async () => {
    const base = make2pMatch(42);
    const finished: MatchState = {
      ...base,
      phase: 'finished',
      turnCount: 30,
      lastRoll: 3,
      rankings: ['p1', 'p2'],
      pawns: base.pawns.map((pawn) =>
        pawn.playerId === 'p1' ? { ...pawn, progress: FINISH_PROGRESS } : pawn
      ),
    };
    await saveMatchSnapshot(finished);

    const user = userEvent.setup();
    await renderMatchScreen();

    expect(await screen.findByText('Player 1 Wins!')).toBeOnTheScreen();
    expect(screen.getByTestId('podium-rank-1')).toHaveTextContent(/1st.*Player 1/);

    await user.press(screen.getByRole('button', { name: 'Play Again' }));
    const rematched = await loadMatchSnapshot();
    expect(rematched?.phase).toBe('awaiting_roll');
    expect(rematched?.turnCount).toBe(0);
    expect(screen.queryByTestId('podium-modal')).toBeNull();

    // Restore finished match and verify Back to Lobby discards snapshot
    await saveMatchSnapshot(finished);
    await screen.unmount();
    await renderMatchScreen();
    expect(await screen.findByText('Player 1 Wins!')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Back to Lobby' }));
    expect(await loadMatchSnapshot()).toBeNull();
    expect(mockReplace).toHaveBeenCalledTimes(1);
    expect(mockReplace).toHaveBeenCalledWith('/');
  });

  it('disables die during CPU turn and automatically executes CPU roll', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    const seed = 101;
    const base = make2pMatch(seed, 'cpu');
    const cpuTurn: MatchState = {
      ...base,
      currentPlayerIndex: 1,
      phase: 'awaiting_roll',
    };
    const expectedRoll = rollDice(cpuTurn);
    expect(expectedRoll.ok).toBe(true);
    await saveMatchSnapshot(cpuTurn);

    await renderMatchScreen();
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByText('CPU 2 is rolling…')).toBeOnTheScreen();
    expect(screen.getByTestId('tactile-die')).toBeDisabled();

    await act(async () => {
      jest.advanceTimersByTime(CPU_DELAYS_MS.normal.roll);
    });
    const updated = await loadMatchSnapshot();
    expect(updated?.turnCount).toBe(1);
  });

  it('shows ChallengePromptModal immediately on mid-prompt resume and displays outcome copy after resolve', async () => {
    const base = createMatch({
      seed: 42,
      variantId: 'truth-or-dare',
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    const paused: MatchState = {
      ...base,
      phase: 'awaiting_prompt',
      pendingPrompt: {
        id: 'tod-resume',
        type: 'truth_or_dare',
        actorPlayerId: 'p2',
        targetPlayerId: 'p1',
        payload: {
          tile: 5,
          attackerPawnId: 'red-0',
          capturedPawnId: 'yellow-0',
          truthId: 'truth-01',
          truthText: 'Resume truth question',
          dareId: 'dare-01',
          dareText: 'Resume dare task',
        },
      },
      pendingTurn: {
        nextPlayerIndex: 0,
        nextPhase: 'awaiting_roll',
        consecutiveSixes: 0,
        bonusRollReason: 'capture',
      },
    };
    await saveMatchSnapshot(paused);

    const user = userEvent.setup();
    await renderMatchScreen();

    expect(await screen.findByTestId('match-variant-badge')).toHaveTextContent('Truth/Dare');
    expect(await screen.findByTestId('challenge-prompt-modal')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: 'Choose Truth' }));
    expect(screen.getByText('Resume truth question')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Done' }));

    expect(screen.queryByTestId('challenge-prompt-modal')).toBeNull();
    expect(await screen.findByText('Bob completed a Truth! Bonus roll')).toBeOnTheScreen();
  });
});
