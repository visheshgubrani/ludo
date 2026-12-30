import { type AudioPlayer, type AudioSource, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef } from 'react';

import { type GameEvent, YARD_PROGRESS } from '@/engine';

export type SoundEffect = 'roll' | 'hop' | 'capture' | 'finish' | 'skip';

const DEFAULT_STEP_MS = 100;
const DEFAULT_DEPLOY_MS = 200;
const DEFAULT_REDUCED_MS = 90;

export interface PlayEventsOptions {
  readonly reducedMotion?: boolean;
}

export interface MatchFeedbackOptions {
  readonly soundEnabled?: boolean;
  readonly hapticsEnabled?: boolean;
  readonly reducedMotion?: boolean;
}

export interface MatchFeedback {
  readonly playEvents: (events: readonly GameEvent[], options?: PlayEventsOptions) => void;
  readonly setSoundEnabled: (enabled: boolean) => void;
  readonly setHapticsEnabled: (enabled: boolean) => void;
  readonly dispose: () => void;
}

const SOUND_SOURCES: Readonly<Record<SoundEffect, AudioSource>> = {
  roll: require('../../assets/sounds/dice-roll.wav') as AudioSource,
  hop: require('../../assets/sounds/pawn-hop.wav') as AudioSource,
  capture: require('../../assets/sounds/capture.wav') as AudioSource,
  finish: require('../../assets/sounds/finish.wav') as AudioSource,
  skip: require('../../assets/sounds/turn-skip.wav') as AudioSource,
};

const SOUND_KEYS: readonly SoundEffect[] = ['roll', 'hop', 'capture', 'finish', 'skip'];

function safeRunPromise(fn: () => Promise<unknown>): void {
  try {
    void fn().catch(() => {});
  } catch {
    // Degrade silently when native audio or haptics are unavailable.
  }
}

export function createMatchFeedback(options: MatchFeedbackOptions = {}): MatchFeedback {
  let soundEnabled = options.soundEnabled ?? true;
  let hapticsEnabled = options.hapticsEnabled ?? true;
  let defaultReducedMotion = options.reducedMotion ?? false;
  let disposed = false;
  const pendingTimers = new Set<ReturnType<typeof setTimeout>>();

  safeRunPromise(() =>
    setAudioModeAsync({
      playsInSilentMode: false,
      interruptionMode: 'mixWithOthers',
    })
  );

  const players = new Map<SoundEffect, AudioPlayer>();
  for (const key of SOUND_KEYS) {
    try {
      players.set(key, createAudioPlayer(SOUND_SOURCES[key]));
    } catch {
      // Leave missing slot empty so remaining cues continue to work.
    }
  }

  function clearPendingTimers(): void {
    for (const timer of pendingTimers) {
      clearTimeout(timer);
    }
    pendingTimers.clear();
  }

  function scheduleCue(delayMs: number, fn: () => void): void {
    if (delayMs <= 0) {
      fn();
      return;
    }
    const timer = setTimeout(() => {
      pendingTimers.delete(timer);
      if (!disposed) {
        fn();
      }
    }, delayMs);
    pendingTimers.add(timer);
  }

  function playSound(key: SoundEffect): void {
    if (!soundEnabled || disposed) {
      return;
    }
    const player = players.get(key);
    if (!player) {
      return;
    }
    try {
      const seekResult = player.seekTo(0);
      if (seekResult && typeof seekResult.catch === 'function') {
        void seekResult.catch(() => {});
      }
      player.play();
    } catch {
      // Ignore playback errors on unsupported devices.
    }
  }

  function triggerHaptic(action: () => Promise<unknown>): void {
    if (!hapticsEnabled || disposed) {
      return;
    }
    safeRunPromise(action);
  }

  function playEvents(events: readonly GameEvent[], playOptions?: PlayEventsOptions): void {
    if (disposed) {
      return;
    }
    // Cancel stale move/capture cues from any previous batch before scheduling the new one.
    if (events.some((event) => event.type === 'pawn_moved')) {
      clearPendingTimers();
    }

    const reducedMotion = playOptions?.reducedMotion ?? defaultReducedMotion;
    const moveEvent = events.find((event) => event.type === 'pawn_moved');
    const isDeploy = moveEvent?.fromProgress === YARD_PROGRESS;
    const steps = moveEvent
      ? isDeploy
        ? 1
        : Math.max(1, moveEvent.toProgress - moveEvent.fromProgress)
      : 0;
    const arrivalDelayMs = moveEvent
      ? reducedMotion
        ? DEFAULT_REDUCED_MS
        : isDeploy
          ? DEFAULT_DEPLOY_MS
          : steps * DEFAULT_STEP_MS
      : 0;

    for (const event of events) {
      switch (event.type) {
        case 'dice_rolled':
          playSound('roll');
          triggerHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
          break;
        case 'pawn_moved': {
          const tickCount = reducedMotion || isDeploy ? 1 : Math.min(6, steps);
          for (let i = 0; i < tickCount; i += 1) {
            scheduleCue(i * DEFAULT_STEP_MS, () => {
              playSound('hop');
              if (i === 0) {
                triggerHaptic(() => Haptics.selectionAsync());
              }
            });
          }
          break;
        }
        case 'pawn_captured':
          scheduleCue(arrivalDelayMs, () => {
            playSound('capture');
            triggerHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy));
          });
          break;
        case 'player_finished':
        case 'match_finished':
          scheduleCue(arrivalDelayMs, () => {
            playSound('finish');
            triggerHaptic(() =>
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)
            );
          });
          break;
        case 'turn_skipped':
        case 'turn_forfeited':
          playSound('skip');
          triggerHaptic(() => Haptics.selectionAsync());
          break;
        case 'prompt_opened':
          scheduleCue(arrivalDelayMs, () => {
            triggerHaptic(() =>
              Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)
            );
          });
          break;
        case 'prompt_resolved':
          triggerHaptic(() => Haptics.selectionAsync());
          break;
        default:
          break;
      }
    }
  }

  return {
    playEvents,
    setSoundEnabled(enabled: boolean) {
      soundEnabled = enabled;
      if (!enabled) {
        clearPendingTimers();
      }
    },
    setHapticsEnabled(enabled: boolean) {
      hapticsEnabled = enabled;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      clearPendingTimers();
      for (const player of players.values()) {
        try {
          player.release();
        } catch {
          // Ignore release errors during teardown.
        }
      }
      players.clear();
    },
  };
}

export function useMatchFeedback(
  soundEnabled: boolean,
  hapticsEnabled = true,
  reducedMotion = false
): (events: readonly GameEvent[]) => void {
  const feedbackRef = useRef<MatchFeedback | null>(null);
  const reducedMotionRef = useRef(reducedMotion);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    const controller = createMatchFeedback({ soundEnabled, hapticsEnabled, reducedMotion });
    feedbackRef.current = controller;
    return () => {
      controller.dispose();
      feedbackRef.current = null;
    };
    // Create the pooled native players once on mount and update toggles via the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    feedbackRef.current?.setSoundEnabled(soundEnabled);
    feedbackRef.current?.setHapticsEnabled(hapticsEnabled);
  }, [soundEnabled, hapticsEnabled]);

  return (events: readonly GameEvent[]) => {
    feedbackRef.current?.playEvents(events, { reducedMotion: reducedMotionRef.current });
  };
}
