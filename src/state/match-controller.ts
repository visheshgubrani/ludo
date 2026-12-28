import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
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

import { useSettings } from './settings-context';

export const CPU_DELAYS_MS = {
  normal: { roll: 450, move: 350 },
  fast: { roll: 200, move: 150 },
} as const;

export const DIE_WATCHDOG_MS = 1200;
export const BOARD_WATCHDOG_MS = 2600;

export function generateMatchSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
}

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
  const playEvents = useMatchFeedback(settings.soundEnabled, settings.hapticsEnabled);

  const [match, setMatch] = useState<MatchState | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [lastEvents, setLastEvents] = useState<readonly GameEvent[]>([]);
  const [isDieRolling, setIsDieRolling] = useState(false);
  const [isBoardAnimating, setIsBoardAnimating] = useState(false);
  const [rollNonce, setRollNonce] = useState(0);
  const [isAppActive, setIsAppActive] = useState(AppState.currentState !== 'background' && AppState.currentState !== 'inactive');

  const matchRef = useRef<MatchState | null>(null);
  const hydratedRef = useRef(false);
  const dieRollingRef = useRef(false);
  const boardAnimatingRef = useRef(false);
  const appActiveRef = useRef(isAppActive);
  const playEventsRef = useRef(playEvents);
  const seedGeneratorRef = useRef(seedGenerator);
  const cpuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dieWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boardWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    playEventsRef.current = playEvents;
  }, [playEvents]);

  useEffect(() => {
    seedGeneratorRef.current = seedGenerator;
  }, [seedGenerator]);

  const clearCpuTimer = useCallback(() => {
    if (cpuTimerRef.current !== null) {
      clearTimeout(cpuTimerRef.current);
      cpuTimerRef.current = null;
    }
  }, []);

  const clearWatchdogs = useCallback(() => {
    if (dieWatchdogRef.current !== null) {
      clearTimeout(dieWatchdogRef.current);
      dieWatchdogRef.current = null;
    }
    if (boardWatchdogRef.current !== null) {
      clearTimeout(boardWatchdogRef.current);
      boardWatchdogRef.current = null;
    }
  }, []);

  const handleDieAnimationEnd = useCallback(() => {
    if (dieWatchdogRef.current !== null) {
      clearTimeout(dieWatchdogRef.current);
      dieWatchdogRef.current = null;
    }
    dieRollingRef.current = false;
    setIsDieRolling(false);
  }, []);

  const handleBoardAnimationStateChange = useCallback((animating: boolean) => {
    if (!animating && boardWatchdogRef.current !== null) {
      clearTimeout(boardWatchdogRef.current);
      boardWatchdogRef.current = null;
    }
    boardAnimatingRef.current = animating;
    setIsBoardAnimating(animating);
  }, []);

  const startDieLock = useCallback(() => {
    dieRollingRef.current = true;
    setIsDieRolling(true);
    setRollNonce((nonce) => nonce + 1);
    if (dieWatchdogRef.current !== null) {
      clearTimeout(dieWatchdogRef.current);
    }
    dieWatchdogRef.current = setTimeout(() => {
      dieWatchdogRef.current = null;
      dieRollingRef.current = false;
      setIsDieRolling(false);
    }, DIE_WATCHDOG_MS);
  }, []);

  const startBoardLock = useCallback(() => {
    boardAnimatingRef.current = true;
    setIsBoardAnimating(true);
    if (boardWatchdogRef.current !== null) {
      clearTimeout(boardWatchdogRef.current);
    }
    boardWatchdogRef.current = setTimeout(() => {
      boardWatchdogRef.current = null;
      boardAnimatingRef.current = false;
      setIsBoardAnimating(false);
    }, BOARD_WATCHDOG_MS);
  }, []);

  // Hydrate active local match snapshot on mount.
  useEffect(() => {
    let active = true;
    loadMatchSnapshot()
      .then((saved) => {
        if (!active) {
          return;
        }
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
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const wasActive = appActiveRef.current;
      const nowActive = nextState === 'active';
      appActiveRef.current = nowActive;
      setIsAppActive(nowActive);

      if (!nowActive) {
        clearCpuTimer();
        clearWatchdogs();
        return;
      }

      if (!wasActive) {
        clearWatchdogs();
        dieRollingRef.current = false;
        boardAnimatingRef.current = false;
        setIsDieRolling(false);
        setIsBoardAnimating(false);
        setLastEvents([]);
      }
    });

    return () => {
      subscription.remove();
      clearCpuTimer();
      clearWatchdogs();
    };
  }, [clearCpuTimer, clearWatchdogs]);

  const executeRoll = useCallback(
    (source: 'human' | 'cpu') => {
      const current = matchRef.current;
      if (!hydratedRef.current || !current || dieRollingRef.current || boardAnimatingRef.current) {
        return;
      }
      const active = current.players[current.currentPlayerIndex];
      if (!active || current.phase !== 'awaiting_roll') {
        return;
      }
      if (source === 'human' && active.kind === 'cpu') {
        return;
      }
      if (source === 'cpu' && active.kind !== 'cpu') {
        return;
      }

      const rolled = rollDice(current);
      if (!rolled.ok) {
        return;
      }

      startDieLock();
      matchRef.current = rolled.state;
      setMatch(rolled.state);
      setLastEvents(rolled.events);
      void saveMatchSnapshot(rolled.state).catch(() => {});
      playEventsRef.current(rolled.events);
    },
    [startDieLock]
  );

  const executeMove = useCallback(
    (pawnId: string, source: 'human' | 'cpu') => {
      const current = matchRef.current;
      if (!hydratedRef.current || !current || dieRollingRef.current || boardAnimatingRef.current) {
        return;
      }
      const active = current.players[current.currentPlayerIndex];
      if (!active || current.phase !== 'awaiting_move') {
        return;
      }
      if (source === 'human' && active.kind === 'cpu') {
        return;
      }
      if (source === 'cpu' && active.kind !== 'cpu') {
        return;
      }

      const variant = getVariantRules(current.variantId) ?? classicVariant;
      const moved = applyMove(current, pawnId, variant);
      if (!moved.ok) {
        return;
      }

      if (moved.events.some((event) => event.type === 'pawn_moved')) {
        startBoardLock();
      }
      matchRef.current = moved.state;
      setMatch(moved.state);
      setLastEvents(moved.events);
      void saveMatchSnapshot(moved.state).catch(() => {});
      playEventsRef.current(moved.events);
    },
    [startBoardLock]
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
      if (!resumed.ok) {
        return;
      }
      matchRef.current = resumed.state;
      setMatch(resumed.state);
      setLastEvents(resumed.events);
      void saveMatchSnapshot(resumed.state).catch(() => {});
      playEventsRef.current(resumed.events);
    },
    []
  );

  const resolveChallenge = useCallback(
    (outcome: TruthOrDarePlayerOutcome) => {
      executeResolvePrompt(outcome);
    },
    [executeResolvePrompt]
  );

  const roll = useCallback(() => {
    executeRoll('human');
  }, [executeRoll]);

  const selectPawn = useCallback(
    (pawnId: string) => {
      executeMove(pawnId, 'human');
    },
    [executeMove]
  );

  const restartWithCurrentPlayers = useCallback(() => {
    const current = matchRef.current;
    if (!hydratedRef.current || !current) {
      return;
    }
    clearCpuTimer();
    clearWatchdogs();
    dieRollingRef.current = false;
    boardAnimatingRef.current = false;
    setIsDieRolling(false);
    setIsBoardAnimating(false);

    const fresh = createMatch({
      seed: seedGeneratorRef.current(),
      players: current.players,
      variantId: current.variantId,
    });
    matchRef.current = fresh;
    setMatch(fresh);
    setLastEvents([]);
    void saveMatchSnapshot(fresh).catch(() => {});
  }, [clearCpuTimer, clearWatchdogs]);

  const discardMatch = useCallback(async () => {
    clearCpuTimer();
    clearWatchdogs();
    dieRollingRef.current = false;
    boardAnimatingRef.current = false;
    setIsDieRolling(false);
    setIsBoardAnimating(false);
    matchRef.current = null;
    setMatch(null);
    setLastEvents([]);
    await clearMatchSnapshot().catch(() => {});
  }, [clearCpuTimer, clearWatchdogs]);

  const activePlayer = match ? (match.players[match.currentPlayerIndex] ?? match.players[0]) : null;
  const isCpuTurn = Boolean(match && match.phase !== 'finished' && activePlayer?.kind === 'cpu');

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
        cpuTimerRef.current = setTimeout(() => {
          cpuTimerRef.current = null;
          executeResolvePrompt('auto_skipped');
        }, Math.min(150, CPU_DELAYS_MS[settings.cpuSpeed].move));
      }
      return clearCpuTimer;
    }

    if (!isCpuTurn) {
      return;
    }

    const baseDelays = CPU_DELAYS_MS[settings.cpuSpeed];
    const delayMs =
      match.phase === 'awaiting_roll'
        ? reducedMotion
          ? Math.min(150, baseDelays.roll)
          : baseDelays.roll
        : reducedMotion
          ? Math.min(150, baseDelays.move)
          : baseDelays.move;

    if (match.phase === 'awaiting_roll') {
      cpuTimerRef.current = setTimeout(() => {
        cpuTimerRef.current = null;
        executeRoll('cpu');
      }, delayMs);
    } else if (match.phase === 'awaiting_move') {
      cpuTimerRef.current = setTimeout(() => {
        cpuTimerRef.current = null;
        const current = matchRef.current;
        if (!current) {
          return;
        }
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
    executeRoll,
    executeMove,
    executeResolvePrompt,
  ]);

  const dieDisabled =
    !hydrated ||
    !match ||
    isCpuTurn ||
    isDieRolling ||
    isBoardAnimating ||
    match.phase !== 'awaiting_roll';

  const boardDisabled =
    !hydrated ||
    !match ||
    isCpuTurn ||
    isDieRolling ||
    isBoardAnimating ||
    match.phase !== 'awaiting_move';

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
