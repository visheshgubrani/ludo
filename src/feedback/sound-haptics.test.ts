import * as Audio from 'expo-audio';
import * as Haptics from 'expo-haptics';

import type { GameEvent } from '@/engine';
import { createSeededRandom } from '@/engine/test-helpers';

import { createMatchFeedback } from './sound-haptics';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: {
    Light: 'light',
    Medium: 'medium',
    Heavy: 'heavy',
  },
  NotificationFeedbackType: {
    Success: 'success',
    Warning: 'warning',
    Error: 'error',
  },
}));

function makePlayerMock() {
  return {
    play: jest.fn(),
    seekTo: jest.fn().mockResolvedValue(undefined),
    release: jest.fn(),
  };
}

describe('sound-haptics', () => {
  let players: ReturnType<typeof makePlayerMock>[];

  beforeEach(() => {
    jest.clearAllMocks();
    players = [];
    jest.mocked(Audio.createAudioPlayer).mockImplementation(() => {
      const player = makePlayerMock();
      players.push(player);
      return player as unknown as Audio.AudioPlayer;
    });
  });

  it('configures mixWithOthers audio mode with zero recording and creates pooled SFX players', () => {
    const feedback = createMatchFeedback();

    expect(Audio.setAudioModeAsync).toHaveBeenCalledWith({
      playsInSilentMode: false,
      interruptionMode: 'mixWithOthers',
    });
    expect(Audio.createAudioPlayer).toHaveBeenCalledTimes(5);

    feedback.dispose();
    for (const player of players) {
      expect(player.release).toHaveBeenCalledTimes(1);
    }
  });

  it('maps engine events to SFX clips with arrival-synced capture/finish cues and per-hop ticks', () => {
    jest.useFakeTimers();
    try {
      const feedback = createMatchFeedback();
      const events: GameEvent[] = [
        { type: 'dice_rolled', playerId: 'p1', value: 6 },
        { type: 'pawn_moved', playerId: 'p1', pawnId: 'red-0', fromProgress: 0, toProgress: 4 },
        {
          type: 'pawn_captured',
          attackerPlayerId: 'p1',
          attackerPawnId: 'red-0',
          capturedPlayerId: 'p2',
          capturedPawnId: 'yellow-0',
          tile: 4,
        },
        { type: 'player_finished', playerId: 'p1', rank: 1 },
        { type: 'turn_skipped', playerId: 'p2', reason: 'no_legal_moves' },
      ];

      feedback.playEvents(events);

      // Immediate cues at tap time: roll, first hop, skip. Capture & finish wait for arrival!
      expect(players[0].seekTo).toHaveBeenCalledWith(0);
      expect(players[0].play).toHaveBeenCalledTimes(1);
      expect(players[1].play).toHaveBeenCalledTimes(1);
      expect(players[2].play).not.toHaveBeenCalled();
      expect(players[3].play).not.toHaveBeenCalled();
      expect(players[4].play).toHaveBeenCalledTimes(1);

      expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Light);
      expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);

      // Advance past all 4 hop ticks (4 * 100 ms = 400 ms).
      jest.advanceTimersByTime(400);
      expect(players[1].play).toHaveBeenCalledTimes(4);
      expect(players[2].play).toHaveBeenCalledTimes(1);
      expect(players[3].play).toHaveBeenCalledTimes(1);
      expect(Haptics.impactAsync).toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
      expect(Haptics.notificationAsync).toHaveBeenCalledWith(
        Haptics.NotificationFeedbackType.Success
      );
      expect(Haptics.selectionAsync).toHaveBeenCalled();
      feedback.dispose();
    } finally {
      jest.useRealTimers();
    }
  });

  it('cancels pending capture cues when muted, disposed, or superseded before arrival', () => {
    jest.useFakeTimers();
    try {
      const captureBatch: GameEvent[] = [
        { type: 'pawn_moved', playerId: 'p1', pawnId: 'red-0', fromProgress: 0, toProgress: 4 },
        {
          type: 'pawn_captured',
          attackerPlayerId: 'p1',
          attackerPawnId: 'red-0',
          capturedPlayerId: 'p2',
          capturedPawnId: 'yellow-0',
          tile: 4,
        },
      ];

      // 1. Mute before arrival cancels pending cue.
      const muted = createMatchFeedback();
      muted.playEvents(captureBatch);
      muted.setSoundEnabled(false);
      jest.advanceTimersByTime(600);
      expect(players[2].play).not.toHaveBeenCalled();
      expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
      muted.dispose();

      // 2. Dispose before arrival cancels pending cue.
      const disposed = createMatchFeedback();
      disposed.playEvents(captureBatch);
      disposed.dispose();
      jest.advanceTimersByTime(600);
      expect(players[2].play).not.toHaveBeenCalled();
      expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);

      // 3. New pawn_moved batch before arrival cancels stale capture cue.
      const superseded = createMatchFeedback();
      superseded.playEvents(captureBatch);
      superseded.playEvents([
        { type: 'pawn_moved', playerId: 'p1', pawnId: 'red-1', fromProgress: 0, toProgress: 1 },
      ]);
      jest.advanceTimersByTime(600);
      expect(players[2].play).not.toHaveBeenCalled();
      expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
      superseded.dispose();
    } finally {
      jest.useRealTimers();
    }
  });

  it('never plays deferred capture/home cues after any generated cancel action', () => {
    jest.useFakeTimers();
    try {
      const random = createSeededRandom(0xfeed);
      const deferredBatch: GameEvent[] = [
        { type: 'pawn_moved', playerId: 'p1', pawnId: 'red-0', fromProgress: 0, toProgress: 4 },
        {
          type: 'pawn_captured',
          attackerPlayerId: 'p1',
          attackerPawnId: 'red-0',
          capturedPlayerId: 'p2',
          capturedPawnId: 'yellow-0',
          tile: 4,
        },
        { type: 'player_finished', playerId: 'p1', rank: 1 },
      ];

      for (let run = 0; run < 24; run += 1) {
        jest.clearAllMocks();
        players.length = 0;
        const feedback = createMatchFeedback();
        feedback.playEvents(deferredBatch);

        const cancelAction = Math.floor(random() * 3);
        if (cancelAction === 0) {
          feedback.setSoundEnabled(false);
        } else if (cancelAction === 1) {
          feedback.dispose();
        } else {
          feedback.playEvents([
            { type: 'pawn_moved', playerId: 'p1', pawnId: 'red-1', fromProgress: 0, toProgress: 1 },
          ]);
        }

        const capturePlayer = players[2];
        const finishPlayer = players[3];
        jest.advanceTimersByTime(1000);

        expect(capturePlayer.play).not.toHaveBeenCalled();
        expect(finishPlayer.play).not.toHaveBeenCalled();
        expect(Haptics.impactAsync).not.toHaveBeenCalledWith(Haptics.ImpactFeedbackStyle.Heavy);
        expect(Haptics.notificationAsync).not.toHaveBeenCalledWith(
          Haptics.NotificationFeedbackType.Success
        );
        feedback.dispose();
      }
    } finally {
      jest.useRealTimers();
    }
  });

  it('honors live soundEnabled and hapticsEnabled toggles', () => {
    const feedback = createMatchFeedback({ soundEnabled: false, hapticsEnabled: false });

    feedback.playEvents([{ type: 'dice_rolled', playerId: 'p1', value: 4 }]);
    expect(players[0].play).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    feedback.setSoundEnabled(true);
    feedback.playEvents([{ type: 'dice_rolled', playerId: 'p1', value: 4 }]);
    expect(players[0].play).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).not.toHaveBeenCalled();

    feedback.setHapticsEnabled(true);
    feedback.setSoundEnabled(false);
    feedback.playEvents([{ type: 'dice_rolled', playerId: 'p1', value: 4 }]);
    expect(players[0].play).toHaveBeenCalledTimes(1);
    expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);

    feedback.dispose();
  });

  it('silently degrades when native audio or haptics calls throw or reject', () => {
    jest.mocked(Audio.setAudioModeAsync).mockRejectedValueOnce(new Error('no audio session'));
    jest.mocked(Audio.createAudioPlayer).mockImplementationOnce(() => {
      throw new Error('player unavailable');
    });
    jest.mocked(Haptics.impactAsync).mockRejectedValueOnce(new Error('no vibrator'));

    const feedback = createMatchFeedback();

    expect(() => {
      feedback.playEvents([
        { type: 'dice_rolled', playerId: 'p1', value: 2 },
        { type: 'turn_forfeited', playerId: 'p1', reason: 'triple_six' },
      ]);
      feedback.dispose();
    }).not.toThrow();
  });

  it('triggers subtle haptics on prompt_opened and prompt_resolved and respects hapticsEnabled', () => {
    const feedback = createMatchFeedback({ soundEnabled: true, hapticsEnabled: true });

    feedback.playEvents([
      {
        type: 'prompt_opened',
        prompt: {
          id: 'tod-1',
          type: 'truth_or_dare',
          actorPlayerId: 'p2',
          targetPlayerId: 'p1',
          payload: { truthText: 'Hi', dareText: 'Wave' },
        },
      },
      {
        type: 'prompt_resolved',
        promptId: 'tod-1',
        actorPlayerId: 'p2',
        outcome: 'truth_done',
      },
    ]);

    expect(Haptics.notificationAsync).toHaveBeenCalledWith(
      Haptics.NotificationFeedbackType.Warning
    );
    expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);

    jest.clearAllMocks();
    feedback.setHapticsEnabled(false);
    feedback.playEvents([
      {
        type: 'prompt_resolved',
        promptId: 'tod-1',
        actorPlayerId: 'p2',
        outcome: 'skipped',
      },
    ]);
    expect(Haptics.selectionAsync).not.toHaveBeenCalled();
    feedback.dispose();
  });
});
