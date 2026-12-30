import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import * as Reanimated from 'react-native-reanimated';

import {
  applyMove,
  chooseCpuMove,
  createMatch,
  getLegalMoves,
  rollDice,
  type MatchState,
} from '@/engine';
import { loadMatchSnapshot, saveMatchSnapshot } from '@/storage/match-storage';
import { saveUserSettings } from '@/storage/settings-storage';

import {
  CPU_DELAYS_MS,
  FORCED_MOVE_DELAY_MS,
  useMatchController,
  type MatchController,
} from './match-controller';
import { SettingsProvider } from './settings-context';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

function makeHumanVsCpu(seed = 101): MatchState {
  return createMatch({
    seed,
    players: [
      { id: 'p1', name: 'Human', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Bot', color: 'yellow', kind: 'cpu' },
    ],
  });
}

function findSeedWithRoll(target: number, startSeed = 1): number {
  for (let i = 0; i < 500; i += 1) {
    const seed = (Math.imul(startSeed + i, 2654435761) >>> 0);
    const state = makeHumanVsCpu(seed);
    const rolled = rollDice(state);
    if (rolled.ok && rolled.state.lastRoll === target) {
      return seed;
    }
  }
  throw new Error(`Could not find seed rolling ${target}`);
}

interface HarnessProps {
  readonly isFocused?: boolean;
  readonly seedGenerator?: () => number;
  readonly onUpdate: (controller: MatchController) => void;
}

function Harness({ isFocused = true, seedGenerator, onUpdate }: HarnessProps) {
  const controller = useMatchController({ isFocused, seedGenerator });
  onUpdate(controller);
  return null;
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mountController(options?: {
  isFocused?: boolean;
  seedGenerator?: () => number;
}) {
  let latest!: MatchController;
  const view = await render(
    <SettingsProvider>
      <Harness
        isFocused={options?.isFocused ?? true}
        seedGenerator={options?.seedGenerator}
        onUpdate={(controller) => {
          latest = controller;
        }}
      />
    </SettingsProvider>
  );
  await flushMicrotasks();

  return {
    get current() {
      return latest;
    },
    async rerenderWith(next: { isFocused: boolean; seedGenerator?: () => number }) {
      await view.rerender(
        <SettingsProvider>
          <Harness
            isFocused={next.isFocused}
            seedGenerator={next.seedGenerator}
            onUpdate={(controller) => {
              latest = controller;
            }}
          />
        </SettingsProvider>
      );
      await flushMicrotasks();
    },
    unmount: () => view.unmount(),
  };
}

describe('useMatchController', () => {
  let appStateListener: ((status: AppStateStatus) => void) | null = null;
  let removeMock: jest.Mock;

  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'] });
    await AsyncStorage.clear();
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
    appStateListener = null;
    removeMock = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateListener = handler;
      return { remove: removeMock };
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('runs a full human roll/move and automated CPU roll/move turn cycle', async () => {
    const seed = findSeedWithRoll(6);
    const initial = makeHumanVsCpu(seed);
    // Start directly on CPU's turn by skipping p1 to p2 after a non-6 roll
    const cpuReady: MatchState = {
      ...initial,
      currentPlayerIndex: 1,
      phase: 'awaiting_roll',
      lastRoll: null,
    };
    await saveMatchSnapshot(cpuReady);

    const mounted = await mountController();
    expect(mounted.current.hydrated).toBe(true);
    expect(mounted.current.isCpuTurn).toBe(true);
    expect(mounted.current.dieDisabled).toBe(true);

    // Human tap is ignored during CPU turn
    await act(async () => {
      mounted.current.roll();
    });
    expect(mounted.current.match?.turnCount).toBe(0);

    // Advance CPU roll delay
    await act(async () => {
      jest.advanceTimersByTime(CPU_DELAYS_MS.normal.roll);
    });
    expect(mounted.current.match?.turnCount).toBe(1);
    expect(mounted.current.match?.phase).toBe('awaiting_move');
    expect(mounted.current.isDieRolling).toBe(true);

    // Finish die animation -> CPU schedules move delay
    await act(async () => {
      mounted.current.handleDieAnimationEnd();
    });
    expect(mounted.current.isDieRolling).toBe(false);

    const expectedMove = chooseCpuMove(mounted.current.match as MatchState);
    expect(expectedMove).not.toBeNull();

    await act(async () => {
      jest.advanceTimersByTime(CPU_DELAYS_MS.normal.move);
    });
    const movedPawn = mounted.current.match?.pawns.find((p) => p.id === expectedMove);
    expect(movedPawn?.progress).toBe(0);
    expect(mounted.current.isBoardAnimating).toBe(true);

    // Snapshot persisted immediately before animation ends
    const saved = await loadMatchSnapshot();
    expect(saved?.pawns.find((p) => p.id === expectedMove)?.progress).toBe(0);

    await act(async () => {
      mounted.current.handleBoardAnimationStateChange(false);
    });
    expect(mounted.current.isBoardAnimating).toBe(false);
  });

  it('ignores human roll and pawn taps during awaiting_prompt', async () => {
    const base = makeHumanVsCpu(55);
    const awaitingPrompt: MatchState = {
      ...base,
      phase: 'awaiting_prompt',
      lastRoll: 4,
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
    await saveMatchSnapshot(awaitingPrompt);

    const mounted = await mountController();
    expect(mounted.current.dieDisabled).toBe(true);
    expect(mounted.current.boardDisabled).toBe(true);

    await act(async () => {
      mounted.current.roll();
      mounted.current.selectPawn('red-0');
    });
    expect(mounted.current.match?.phase).toBe('awaiting_prompt');
    expect(mounted.current.match?.turnCount).toBe(0);
  });

  it('cancels CPU timers on background and releases stuck animation locks on foreground return', async () => {
    const seed = findSeedWithRoll(6);
    const cpuTurn: MatchState = {
      ...makeHumanVsCpu(seed),
      currentPlayerIndex: 1,
    };
    await saveMatchSnapshot(cpuTurn);

    const mounted = await mountController();
    await act(async () => {
      jest.advanceTimersByTime(CPU_DELAYS_MS.normal.roll);
    });
    // Die animation stays stuck true (simulating OS cancelling Reanimated with finished=false)
    expect(mounted.current.isDieRolling).toBe(true);
    expect(mounted.current.lastEvents.length).toBeGreaterThan(0);

    // Background the app
    await act(async () => {
      appStateListener?.('background');
    });
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    expect(mounted.current.match?.turnCount).toBe(1);

    // Return to foreground -> locks clear and stale lastEvents clear
    await act(async () => {
      appStateListener?.('active');
    });
    expect(mounted.current.isDieRolling).toBe(false);
    expect(mounted.current.isBoardAnimating).toBe(false);
    expect(mounted.current.lastEvents).toHaveLength(0);

    // CPU resumes and executes move cleanly without duplicating roll
    await act(async () => {
      jest.advanceTimersByTime(CPU_DELAYS_MS.normal.move);
    });
    expect(mounted.current.match?.turnCount).toBe(1);
    expect(mounted.current.match?.phase).toBe('awaiting_roll');
  });

  it('unlocks stuck animation locks via watchdog timer even without backgrounding', async () => {
    await saveMatchSnapshot(makeHumanVsCpu(12));
    const mounted = await mountController();

    await act(async () => {
      mounted.current.roll();
    });
    expect(mounted.current.isDieRolling).toBe(true);

    // Advance past die watchdog without calling handleDieAnimationEnd
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    expect(mounted.current.isDieRolling).toBe(false);
  });

  it('pauses CPU timers when blurred and resumes with updated fast cpuSpeed when refocused', async () => {
    await saveUserSettings({
      version: 1,
      soundEnabled: true,
      hapticsEnabled: true,
      cpuSpeed: 'fast',
    });
    const cpuTurn: MatchState = {
      ...makeHumanVsCpu(findSeedWithRoll(3)),
      currentPlayerIndex: 1,
    };
    await saveMatchSnapshot(cpuTurn);

    const mounted = await mountController({ isFocused: false });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(mounted.current.match?.turnCount).toBe(0);

    await mounted.rerenderWith({ isFocused: true });
    await act(async () => {
      jest.advanceTimersByTime(CPU_DELAYS_MS.fast.roll);
    });
    expect(mounted.current.match?.turnCount).toBe(1);
  });

  it('clears pending timers and AppState listener on unmount', async () => {
    const cpuTurn: MatchState = {
      ...makeHumanVsCpu(findSeedWithRoll(4)),
      currentPlayerIndex: 1,
    };
    await saveMatchSnapshot(cpuTurn);

    const mounted = await mountController();
    await mounted.unmount();

    expect(removeMock).toHaveBeenCalledTimes(1);
    await act(async () => {
      jest.advanceTimersByTime(2000);
    });
    const saved = await loadMatchSnapshot();
    expect(saved?.turnCount).toBe(0);
  });

  it('supports human roll, move, rematch with fresh seed, and discardMatch', async () => {
    const seed = findSeedWithRoll(6);
    await saveMatchSnapshot(makeHumanVsCpu(seed));

    let nextSeed = 9999;
    const mounted = await mountController({ seedGenerator: () => nextSeed++ });

    await act(async () => {
      mounted.current.roll();
    });
    await act(async () => {
      mounted.current.handleDieAnimationEnd();
    });
    const legal = getLegalMoves(mounted.current.match as MatchState);
    expect(legal.length).toBeGreaterThan(0);

    await act(async () => {
      mounted.current.selectPawn(legal[0].pawnId);
    });
    expect(mounted.current.isBoardAnimating).toBe(true);
    await act(async () => {
      mounted.current.handleBoardAnimationStateChange(false);
    });

    // Rematch uses fresh seed and keeps exact same players
    await act(async () => {
      mounted.current.rematch();
    });
    expect(mounted.current.match?.seed).toBe(9999);
    expect(mounted.current.match?.turnCount).toBe(0);
    expect(mounted.current.match?.players.map((p) => p.id)).toEqual(['p1', 'p2']);

    // Sanity check engine applyMove compatibility
    const rolled = rollDice(mounted.current.match as MatchState);
    if (rolled.ok && rolled.state.phase === 'awaiting_move') {
      const m = getLegalMoves(rolled.state);
      expect(applyMove(rolled.state, m[0].pawnId).ok).toBe(true);
    }

    await act(async () => {
      await mounted.current.discardMatch();
    });
    expect(mounted.current.match).toBeNull();
    expect(await loadMatchSnapshot()).toBeNull();
  });

  it('opens and persists a Truth-or-Dare prompt on capture and resolves it back to attacker bonus roll', async () => {
    const base = createMatch({
      seed: 42,
      variantId: 'truth-or-dare',
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    const staged: MatchState = {
      ...base,
      phase: 'awaiting_move',
      lastRoll: 3,
      pawns: base.pawns.map((pawn) => {
        if (pawn.id === 'red-0') return { ...pawn, progress: 2 };
        if (pawn.id === 'yellow-0') return { ...pawn, progress: 31 };
        return pawn;
      }),
    };
    await saveMatchSnapshot(staged);

    const mounted = await mountController();
    await act(async () => {
      mounted.current.selectPawn('red-0');
    });
    expect(mounted.current.match?.phase).toBe('awaiting_prompt');
    const savedPrompt = await loadMatchSnapshot();
    expect(savedPrompt?.phase).toBe('awaiting_prompt');
    expect(savedPrompt?.pendingPrompt?.actorPlayerId).toBe('p2');

    await act(async () => {
      mounted.current.handleBoardAnimationStateChange(false);
    });
    await act(async () => {
      (
        mounted.current as unknown as {
          resolveChallenge: (outcome: 'truth_done' | 'dare_done' | 'skipped') => void;
        }
      ).resolveChallenge('truth_done');
    });

    expect(mounted.current.match?.phase).toBe('awaiting_roll');
    expect(mounted.current.match?.currentPlayerIndex).toBe(0);
    expect(mounted.current.lastEvents.some((e) => e.type === 'prompt_resolved')).toBe(true);
    expect((await loadMatchSnapshot())?.phase).toBe('awaiting_roll');
  });

  it('auto-resolves synthetic CPU prompts without deadlocking', async () => {
    const base = createMatch({
      seed: 42,
      variantId: 'truth-or-dare',
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'CPU 2', color: 'yellow', kind: 'cpu' },
      ],
    });
    const synthetic: MatchState = {
      ...base,
      phase: 'awaiting_prompt',
      pendingPrompt: {
        id: 'tod-cpu',
        type: 'truth_or_dare',
        actorPlayerId: 'p2',
        targetPlayerId: 'p1',
        payload: {
          tile: 5,
          attackerPawnId: 'red-0',
          capturedPawnId: 'yellow-0',
          truthId: 't1',
          truthText: 'Test truth',
          dareId: 'd1',
          dareText: 'Test dare',
        },
      },
      pendingTurn: {
        nextPlayerIndex: 0,
        nextPhase: 'awaiting_roll',
        consecutiveSixes: 0,
        bonusRollReason: 'capture',
      },
    };
    await saveMatchSnapshot(synthetic);

    const mounted = await mountController();
    await act(async () => {
      jest.advanceTimersByTime(600);
    });
    expect(mounted.current.match?.phase).toBe('awaiting_roll');
    expect(mounted.current.match?.pendingPrompt).toBeNull();
  });

  it('auto-plays forced single move after a short beat and preserves pacingMode on rematch', async () => {
    const balanced = createMatch({
      seed: 11,
      pacingMode: 'balanced',
      players: [
        { id: 'p1', name: 'Human', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bot', color: 'yellow', kind: 'cpu' },
      ],
    });
    const awaitingForced: MatchState = {
      ...balanced,
      phase: 'awaiting_move',
      lastRoll: 3,
    };
    await saveMatchSnapshot(awaitingForced);

    const mounted = await mountController();
    expect(mounted.current.match?.phase).toBe('awaiting_move');

    await act(async () => {
      jest.advanceTimersByTime(FORCED_MOVE_DELAY_MS);
    });
    expect(mounted.current.match?.pawns.find((p) => p.id === 'red-0')?.progress).toBe(3);

    await act(async () => {
      mounted.current.rematch();
    });
    expect(mounted.current.match?.pacingMode).toBe('balanced');
    expect(mounted.current.match?.pawns.find((p) => p.id === 'red-0')?.progress).toBe(0);
  });

  it('cancels forced auto-move when backgrounded and does not auto-play when two moves exist', async () => {
    let appStateHandler: ((state: AppStateStatus) => void) | null = null;
    const addSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
      appStateHandler = handler;
      return { remove: jest.fn() };
    });
    try {
      const balanced = createMatch({
        seed: 12,
        pacingMode: 'balanced',
        players: [
          { id: 'p1', name: 'Human', color: 'red', kind: 'human' },
          { id: 'p2', name: 'Bot', color: 'yellow', kind: 'cpu' },
        ],
      });
      await saveMatchSnapshot({ ...balanced, phase: 'awaiting_move', lastRoll: 3 });

      const mounted = await mountController();
      await act(async () => {
        appStateHandler?.('background');
      });
      await act(async () => {
        jest.advanceTimersByTime(FORCED_MOVE_DELAY_MS + 100);
      });
      expect(mounted.current.match?.pawns.find((p) => p.id === 'red-0')?.progress).toBe(0);

      // Two distinct pawns on board -> no auto-move even when active.
      const twoChoices: MatchState = {
        ...balanced,
        phase: 'awaiting_move',
        lastRoll: 3,
        pawns: balanced.pawns.map((p) => (p.id === 'red-1' ? { ...p, progress: 5 } : p)),
      };
      await saveMatchSnapshot(twoChoices);
      const mounted2 = await mountController();
      await act(async () => {
        jest.advanceTimersByTime(FORCED_MOVE_DELAY_MS + 100);
      });
      expect(mounted2.current.match?.phase).toBe('awaiting_move');
    } finally {
      addSpy.mockRestore();
    }
  });
});
