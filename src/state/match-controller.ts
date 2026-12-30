import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import {
  type GameEvent,
  type MatchState,
  type PlayerState,
  type TruthOrDarePlayerOutcome,
  applyMove,
  chooseCpuMove,
  classicVariant,
  createMatch,
  getVariantRules,
  resolvePrompt,
  rollDice,
} from '@/engine';
import { useMatchFeedback } from '@/feedback/sound-haptics';
import {
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from '@/storage/match-storage';

import {
  BOARD_WATCHDOG_MS,
  CPU_DELAYS_MS,
  DIE_WATCHDOG_MS,
  FORCED_MOVE_DELAY_MS,
  REDUCED_FORCED_MOVE_DELAY_MS,
  canSourceAct,
  generateMatchSeed,
  getCpuStepDelayMs,
  getInputDisabledFlags,
  useAppActiveTransition,
  useForcedMoveAutoPlay,
  useMatchTimers,
} from './match-timers';
import { useSettings } from './settings-context';

export {
  BOARD_WATCHDOG_MS,
  CPU_DELAYS_MS,
  DIE_WATCHDOG_MS,
  FORCED_MOVE_DELAY_MS,
  REDUCED_FORCED_MOVE_DELAY_MS,
  generateMatchSeed,
};

export interface UseMatchControllerOptions {
  readonly isFocused: boolean;
  readonly seedGenerator?: () => number;
}

export interface MatchController {
  readonly match: MatchState | null;
  readonly hydrated: boolean;
  readonly lastEvents: readonly GameEvent[];
  readonly isDieRolling: boolean;
  readonly isBoardAnimating: boolean;
  readonly rollNonce: number;
  readonly activePlayer: PlayerState | null;
  readonly isCpuTurn: boolean;
  readonly dieDisabled: boolean;
  readonly boardDisabled: boolean;
  readonly roll: () => void;
  readonly selectPawn: (pawnId: string) => void;
  readonly resolveChallenge: (outcome: TruthOrDarePlayerOutcome) => void;
  readonly rematch: () => void;
  readonly resetMatch: () => void;
  readonly discardMatch: () => Promise<void>;
  readonly handleDieAnimationEnd: () => void;
  readonly handleBoardAnimationStateChange: (animating: boolean) => void;
}

export function useMatchController({
  isFocused,
  seedGenerator = generateMatchSeed,
}: UseMatchControllerOptions): MatchController {
  const { settings } = useSettings();
  const reducedMotion = useReducedMotion();
  const playEvents = useMatchFeedback(
    settings.soundEnabled,
    settings.hapticsEnabled,
    reducedMotion
  );
  const {
    clearCpuTimer,
    scheduleCpuTimer,
    clearWatchdogs,
    clearDieWatchdog,
    clearBoardWatchdog,
    startDieWatchdog,
    startBoardWatchdog,
  } = useMatchTimers();

  const [match, setMatch] = useState<MatchState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [lastEvents, setLastEvents] = useState<readonly GameEvent[]>([]);
  const [isDieRolling, setIsDieRolling] = useState(false);
  const [isBoardAnimating, setIsBoardAnimating] = useState(false);
  const [rollNonce, setRollNonce] = useState(0);
  const [isAppActive, setIsAppActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );

  const matchRef = useRef<MatchState | null>(null);
  const hydratedRef = useRef(false);
  const dieRollingRef = useRef(false);
  const boardAnimatingRef = useRef(false);
  const playEventsRef = useRef(playEvents);
  const seedGeneratorRef = useRef(seedGenerator);

  useEffect(() => {
    playEventsRef.current = playEvents;
  }, [playEvents]);

  useEffect(() => {
    seedGeneratorRef.current = seedGenerator;
  }, [seedGenerator]);

  const handleDieAnimationEnd = useCallback(() => {
    clearDieWatchdog();
    dieRollingRef.current = false;
    setIsDieRolling(false);
  }, [clearDieWatchdog]);

  const handleBoardAnimationStateChange = useCallback(
    (animating: boolean) => {
      if (!animating) {
        clearBoardWatchdog();
      }
      boardAnimatingRef.current = animating;
      setIsBoardAnimating(animating);
    },
    [clearBoardWatchdog]
  );

  const startDieLock = useCallback(() => {
    dieRollingRef.current = true;
    setIsDieRolling(true);
    setRollNonce((nonce) => nonce + 1);
    startDieWatchdog(() => {
      dieRollingRef.current = false;
      setIsDieRolling(false);
    });
  }, [startDieWatchdog]);

  const startBoardLock = useCallback(() => {
    boardAnimatingRef.current = true;
    setIsBoardAnimating(true);
    startBoardWatchdog(() => {
      boardAnimatingRef.current = false;
      setIsBoardAnimating(false);
    });
  }, [startBoardWatchdog]);

  const commitState = useCallback((next: MatchState, events: readonly GameEvent[]) => {
    matchRef.current = next;
    setMatch(next);
    setLastEvents(events);
    void saveMatchSnapshot(next).catch(() => {});
    playEventsRef.current(events);
  }, []);

  // Hydrate active local match snapshot on mount.
  useEffect(() => {
    let active = true;
    loadMatchSnapshot()
      .then((saved) => {
        if (!active) return;
        matchRef.current = saved;
        setMatch(saved);
      })
      .catch(() => {
        if (active) {
          matchRef.current = null;
          setMatch(null);
        }
      })
      .finally(() => {
        if (active) {
          hydratedRef.current = true;
          setHydrated(true);
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Pause timers when leaving foreground and settle stale animations when returning.
  useAppActiveTransition({
    onChange: setIsAppActive,
    onBackground: () => {
      clearCpuTimer();
      clearWatchdogs();
    },
    onForeground: () => {
      clearWatchdogs();
      dieRollingRef.current = false;
      boardAnimatingRef.current = false;
      setIsDieRolling(false);
      setIsBoardAnimating(false);
      setLastEvents([]);
    },
    onCleanup: () => {
      clearCpuTimer();
      clearWatchdogs();
    },
  });

  const getReadyMatch = useCallback(
    (phase: MatchState['phase'], source: 'human' | 'cpu'): MatchState | null => {
      const current = matchRef.current;
      if (!hydratedRef.current || !current || dieRollingRef.current || boardAnimatingRef.current) {
        return null;
      }
      const active = current.players[current.currentPlayerIndex];
      if (!active || current.phase !== phase || !canSourceAct(active.kind, source)) return null;
      return current;
    },
    []
  );

  const executeRoll = useCallback(
    (source: 'human' | 'cpu') => {
      const current = getReadyMatch('awaiting_roll', source);
      if (!current) return;
      const rolled = rollDice(current);
      if (!rolled.ok) return;
      startDieLock();
      commitState(rolled.state, rolled.events);
    },
    [commitState, getReadyMatch, startDieLock]
  );

  const executeMove = useCallback(
    (pawnId: string, source: 'human' | 'cpu') => {
      const current = getReadyMatch('awaiting_move', source);
      if (!current) return;
      const variant = getVariantRules(current.variantId) ?? classicVariant;
      const moved = applyMove(current, pawnId, variant);
      if (!moved.ok) return;
      if (moved.events.some((event) => event.type === 'pawn_moved')) startBoardLock();
      commitState(moved.state, moved.events);
    },
    [commitState, getReadyMatch, startBoardLock]
  );

  const executeResolvePrompt = useCallback(
    (outcome: TruthOrDarePlayerOutcome | 'auto_skipped') => {
      const current = matchRef.current;
      if (
        !hydratedRef.current ||
        !current ||
        current.phase !== 'awaiting_prompt' ||
        current.pendingPrompt === null ||
        boardAnimatingRef.current
      ) {
        return;
      }
      const variant = getVariantRules(current.variantId) ?? classicVariant;
      const resumed = resolvePrompt(
        current,
        {
          promptId: current.pendingPrompt.id,
          actorPlayerId: current.pendingPrompt.actorPlayerId,
          outcome,
        },
        variant
      );
      if (!resumed.ok) return;
      commitState(resumed.state, resumed.events);
    },
    [commitState]
  );

  const resolveChallenge = useCallback(
    (outcome: TruthOrDarePlayerOutcome) => executeResolvePrompt(outcome),
    [executeResolvePrompt]
  );
  const roll = useCallback(() => executeRoll('human'), [executeRoll]);
  const activePlayer = match ? (match.players[match.currentPlayerIndex] ?? match.players[0]) : null;
  const isCpuTurn = Boolean(match && match.phase !== 'finished' && activePlayer?.kind === 'cpu');

  const cancelForcedMove = useForcedMoveAutoPlay({
    enabled:
      hydrated &&
      isFocused &&
      isAppActive &&
      Boolean(match) &&
      !isCpuTurn &&
      !isDieRolling &&
      !isBoardAnimating,
    match,
    reducedMotion,
    onAutoMove: (pawnId) => executeMove(pawnId, 'human'),
  });

  const selectPawn = useCallback(
    (pawnId: string) => {
      cancelForcedMove();
      executeMove(pawnId, 'human');
    },
    [cancelForcedMove, executeMove]
  );

  const clearLocks = useCallback(() => {
    cancelForcedMove();
    clearCpuTimer();
    clearWatchdogs();
    dieRollingRef.current = false;
    boardAnimatingRef.current = false;
    setIsDieRolling(false);
    setIsBoardAnimating(false);
  }, [cancelForcedMove, clearCpuTimer, clearWatchdogs]);

  const restartWithCurrentPlayers = useCallback(() => {
    const current = matchRef.current;
    if (!hydratedRef.current || !current) return;
    clearLocks();
    const fresh = createMatch({
      seed: seedGeneratorRef.current(),
      players: current.players,
      variantId: current.variantId,
      pacingMode: current.pacingMode,
    });
    matchRef.current = fresh;
    setMatch(fresh);
    setLastEvents([]);
    void saveMatchSnapshot(fresh).catch(() => {});
  }, [clearLocks]);

  const discardMatch = useCallback(async () => {
    clearLocks();
    matchRef.current = null;
    setMatch(null);
    setLastEvents([]);
    await clearMatchSnapshot().catch(() => {});
  }, [clearLocks]);

  // Automated CPU roll/move loop paused during blur, background, or in-flight animations.
  useEffect(() => {
    clearCpuTimer();
    if (
      !hydrated ||
      !isFocused ||
      !isAppActive ||
      !match ||
      isDieRolling ||
      isBoardAnimating ||
      match.phase === 'finished'
    ) {
      return;
    }

    if (match.phase === 'awaiting_prompt') {
      const promptActor = match.pendingPrompt
        ? match.players.find((player) => player.id === match.pendingPrompt?.actorPlayerId)
        : null;
      if (promptActor?.kind === 'cpu') {
        scheduleCpuTimer(
          () => executeResolvePrompt('auto_skipped'),
          Math.min(150, CPU_DELAYS_MS[settings.cpuSpeed].move)
        );
      }
      return clearCpuTimer;
    }

    if (!isCpuTurn) return;

    const delayMs = getCpuStepDelayMs(settings.cpuSpeed, match.phase, reducedMotion);

    if (match.phase === 'awaiting_roll') {
      scheduleCpuTimer(() => executeRoll('cpu'), delayMs);
    } else if (match.phase === 'awaiting_move') {
      scheduleCpuTimer(() => {
        const current = matchRef.current;
        if (!current) return;
        const chosen = chooseCpuMove(current);
        if (chosen !== null) {
          executeMove(chosen, 'cpu');
        }
      }, delayMs);
    }

    return clearCpuTimer;
  }, [
    hydrated,
    isFocused,
    isAppActive,
    match,
    isCpuTurn,
    isDieRolling,
    isBoardAnimating,
    settings.cpuSpeed,
    reducedMotion,
    clearCpuTimer,
    scheduleCpuTimer,
    executeRoll,
    executeMove,
    executeResolvePrompt,
  ]);

  const { dieDisabled, boardDisabled } = getInputDisabledFlags({
    hydrated,
    hasMatch: Boolean(match),
    isCpuTurn,
    isDieRolling,
    isBoardAnimating,
    phase: match?.phase,
  });

  return {
    match,
    hydrated,
    lastEvents,
    isDieRolling,
    isBoardAnimating,
    rollNonce,
    activePlayer,
    isCpuTurn,
    dieDisabled,
    boardDisabled,
    roll,
    selectPawn,
    resolveChallenge,
    rematch: restartWithCurrentPlayers,
    resetMatch: restartWithCurrentPlayers,
    discardMatch,
    handleDieAnimationEnd,
    handleBoardAnimationStateChange,
  };
}
