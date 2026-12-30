import { useCallback, useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

export const CPU_DELAYS_MS = {
  normal: { roll: 450, move: 350 },
  fast: { roll: 200, move: 150 },
} as const;

export const DIE_WATCHDOG_MS = 1200;
export const BOARD_WATCHDOG_MS = 2600;
export const FORCED_MOVE_DELAY_MS = 180;
export const REDUCED_FORCED_MOVE_DELAY_MS = 60;

export function generateMatchSeed(): number {
  return (Date.now() ^ Math.floor(Math.random() * 0x100000000)) >>> 0;
}

export function canSourceAct(
  activeKind: 'human' | 'cpu',
  source: 'human' | 'cpu'
): boolean {
  return source === 'cpu' ? activeKind === 'cpu' : activeKind !== 'cpu';
}

export function getCpuStepDelayMs(
  cpuSpeed: 'normal' | 'fast',
  phase: 'awaiting_roll' | 'awaiting_move',
  reducedMotion: boolean
): number {
  const base = CPU_DELAYS_MS[cpuSpeed][phase === 'awaiting_roll' ? 'roll' : 'move'];
  return reducedMotion ? Math.min(150, base) : base;
}

export function getInputDisabledFlags(params: {
  readonly hydrated: boolean;
  readonly hasMatch: boolean;
  readonly isCpuTurn: boolean;
  readonly isDieRolling: boolean;
  readonly isBoardAnimating: boolean;
  readonly phase: string | undefined;
}): { readonly dieDisabled: boolean; readonly boardDisabled: boolean } {
  const locked =
    !params.hydrated ||
    !params.hasMatch ||
    params.isCpuTurn ||
    params.isDieRolling ||
    params.isBoardAnimating;
  return {
    dieDisabled: locked || params.phase !== 'awaiting_roll',
    boardDisabled: locked || params.phase !== 'awaiting_move',
  };
}

export interface MatchTimerHandles {
  readonly clearCpuTimer: () => void;
  readonly scheduleCpuTimer: (callback: () => void, delayMs: number) => void;
  readonly clearWatchdogs: () => void;
  readonly clearDieWatchdog: () => void;
  readonly clearBoardWatchdog: () => void;
  readonly startDieWatchdog: (onExpire: () => void) => void;
  readonly startBoardWatchdog: (onExpire: () => void) => void;
}

export function useMatchTimers(): MatchTimerHandles {
  const cpuTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dieWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boardWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearCpuTimer = useCallback(() => {
    if (cpuTimerRef.current !== null) {
      clearTimeout(cpuTimerRef.current);
      cpuTimerRef.current = null;
    }
  }, []);

  const scheduleCpuTimer = useCallback((callback: () => void, delayMs: number) => {
    if (cpuTimerRef.current !== null) {
      clearTimeout(cpuTimerRef.current);
    }
    cpuTimerRef.current = setTimeout(() => {
      cpuTimerRef.current = null;
      callback();
    }, delayMs);
  }, []);

  const clearDieWatchdog = useCallback(() => {
    if (dieWatchdogRef.current !== null) {
      clearTimeout(dieWatchdogRef.current);
      dieWatchdogRef.current = null;
    }
  }, []);

  const clearBoardWatchdog = useCallback(() => {
    if (boardWatchdogRef.current !== null) {
      clearTimeout(boardWatchdogRef.current);
      boardWatchdogRef.current = null;
    }
  }, []);

  const clearWatchdogs = useCallback(() => {
    clearDieWatchdog();
    clearBoardWatchdog();
  }, [clearDieWatchdog, clearBoardWatchdog]);

  const startDieWatchdog = useCallback(
    (onExpire: () => void) => {
      clearDieWatchdog();
      dieWatchdogRef.current = setTimeout(() => {
        dieWatchdogRef.current = null;
        onExpire();
      }, DIE_WATCHDOG_MS);
    },
    [clearDieWatchdog]
  );

  const startBoardWatchdog = useCallback(
    (onExpire: () => void) => {
      clearBoardWatchdog();
      boardWatchdogRef.current = setTimeout(() => {
        boardWatchdogRef.current = null;
        onExpire();
      }, BOARD_WATCHDOG_MS);
    },
    [clearBoardWatchdog]
  );

  return {
    clearCpuTimer,
    scheduleCpuTimer,
    clearWatchdogs,
    clearDieWatchdog,
    clearBoardWatchdog,
    startDieWatchdog,
    startBoardWatchdog,
  };
}

export function useAppActiveTransition(callbacks: {
  readonly onChange: (active: boolean) => void;
  readonly onBackground: () => void;
  readonly onForeground: () => void;
  readonly onCleanup: () => void;
}): void {
  const appActiveRef = useRef(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );
  const callbacksRef = useRef(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  }, [callbacks]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const wasActive = appActiveRef.current;
      const nowActive = nextState === 'active';
      appActiveRef.current = nowActive;
      callbacksRef.current.onChange(nowActive);

      if (!nowActive) {
        callbacksRef.current.onBackground();
        return;
      }
      if (!wasActive) {
        callbacksRef.current.onForeground();
      }
    });

    return () => {
      subscription.remove();
      callbacksRef.current.onCleanup();
    };
  }, []);
}
