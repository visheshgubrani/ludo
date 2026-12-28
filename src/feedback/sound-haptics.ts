import { type AudioPlayer, type AudioSource, createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useEffect, useRef } from 'react';

import type { GameEvent } from '@/engine';

export type SoundEffect = 'roll' | 'hop' | 'capture' | 'finish' | 'skip';

export interface MatchFeedbackOptions {
  readonly soundEnabled?: boolean;
  readonly hapticsEnabled?: boolean;
}

export interface MatchFeedback {
  readonly playEvents: (events: readonly GameEvent[]) => void;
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
  let disposed = false;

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

  function playEvents(events: readonly GameEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'dice_rolled':
          playSound('roll');
          triggerHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
          break;
        case 'pawn_moved':
          playSound('hop');
          triggerHaptic(() => Haptics.selectionAsync());
          break;
        case 'pawn_captured':
          playSound('capture');
          triggerHaptic(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium));
          break;
        case 'player_finished':
        case 'match_finished':
          playSound('finish');
          triggerHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
          break;
        case 'turn_skipped':
        case 'turn_forfeited':
          playSound('skip');
          triggerHaptic(() => Haptics.selectionAsync());
          break;
        case 'prompt_opened':
          triggerHaptic(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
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
    },
    setHapticsEnabled(enabled: boolean) {
      hapticsEnabled = enabled;
    },
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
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
  hapticsEnabled = true
): (events: readonly GameEvent[]) => void {
  const feedbackRef = useRef<MatchFeedback | null>(null);

  useEffect(() => {
    const controller = createMatchFeedback({ soundEnabled, hapticsEnabled });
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
    feedbackRef.current?.playEvents(events);
  };
}
