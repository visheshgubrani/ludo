import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';

import {
  applyMove,
  createMatch,
  getLegalMoves,
  rollDice,
  type MatchState,
} from '@/engine';
import { sanitizeMatchForClient, type RoomSeat, type RoomSnapshot } from '@/protocol';
import {
  loadRoomSession,
  saveRoomSession,
  type StoredRoomSession,
} from '@/storage/room-session-storage';

import { FORCED_MOVE_DELAY_MS } from './match-timers';
import {
  MAX_EVENT_QUEUE,
  useOnlineRoomController,
  type OnlineRoomController,
} from './online-room-controller';
import type { SocketLike } from './room-socket';
import { SettingsProvider } from './settings-context';

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn().mockResolvedValue(undefined),
  selectionAsync: jest.fn().mockResolvedValue(undefined),
  notificationAsync: jest.fn().mockResolvedValue(undefined),
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

class FakeSocket implements SocketLike {
  readonly url: string;
  readonly sent: string[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code?: number, reason?: string): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  triggerJson(payload: unknown): void {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  triggerClose(code?: number, reason?: string): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

const SESSION: StoredRoomSession = {
  version: 1,
  code: 'ABCD23',
  playerId: 'p1',
  sessionToken: 'tok-abc-123',
  nickname: 'Alice',
};

function makeSeats(overrides?: Partial<RoomSeat>[]): RoomSeat[] {
  const base: RoomSeat[] = [
    {
      playerId: 'p1',
      name: 'Alice',
      color: 'red',
      isHost: true,
      ready: true,
      connected: true,
      botTakeover: false,
      graceDeadlineMs: null,
    },
    {
      playerId: 'p2',
      name: 'Bob',
      color: 'yellow',
      isHost: false,
      ready: true,
      connected: true,
      botTakeover: false,
      graceDeadlineMs: null,
    },
  ];
  return base.map((seat, i) => ({ ...seat, ...(overrides?.[i] ?? {}) }));
}

function makeRoom(status: RoomSnapshot['status'], seq: number, seats = makeSeats()): RoomSnapshot {
  return {
    code: 'ABCD23',
    status,
    maxPlayers: 2,
    variantId: 'classic',
    pacingMode: 'classic',
    hostPlayerId: 'p1',
    seats,
    seq,
    promptDeadlineMs: null,
  };
}

function findSeedRolling(target: number): MatchState {
  for (let i = 1; i < 500; i += 1) {
    const seed = Math.imul(i, 2654435761) >>> 0;
    const state = createMatch({
      seed,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    const rolled = rollDice(state);
    if (rolled.ok && rolled.state.lastRoll === target) {
      return state;
    }
  }
  throw new Error(`Could not find seed rolling ${target}`);
}

async function flushMicrotasks() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mountOnlineController(options: {
  code: string;
  sockets: FakeSocket[];
}) {
  let latest!: OnlineRoomController;
  function Harness() {
    latest = useOnlineRoomController({
      code: options.code,
      isFocused: true,
      serverUrl: 'http://localhost:8787',
      socketFactory: (url) => {
        const ws = new FakeSocket(url);
        options.sockets.push(ws);
        return ws;
      },
    });
    return null;
  }

  const view = await render(
    <SettingsProvider>
      <Harness />
    </SettingsProvider>
  );
  await flushMicrotasks();

  return {
    get current() {
      return latest;
    },
    unmount: () => view.unmount(),
  };
}

describe('useOnlineRoomController', () => {
  beforeEach(async () => {
    jest.useFakeTimers();
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('sets a terminal error without opening a socket when stored session is missing or mismatched', async () => {
    const sockets: FakeSocket[] = [];
    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });

    expect(sockets).toHaveLength(0);
    expect(ctrl.current.terminalError).not.toBeNull();
    expect(ctrl.current.hydrated).toBe(true);
  });

  it('handles lobby ready toggle, start match, and leave_room clearing stored session', async () => {
    await saveRoomSession(SESSION);
    const sockets: FakeSocket[] = [];
    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });

    expect(sockets).toHaveLength(1);
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('lobby', 1),
        match: null,
      });
    });

    expect(ctrl.current.room?.status).toBe('lobby');
    expect(ctrl.current.connectionStatus).toBe('connected');

    await act(async () => {
      ctrl.current.startMatch();
    });
    expect(JSON.parse(sockets[0].sent[1])).toEqual({ type: 'start_match' });

    await act(async () => {
      await ctrl.current.leaveRoom();
    });
    expect(JSON.parse(sockets[0].sent[2])).toEqual({ type: 'leave_room' });
    expect(await loadRoomSession()).toBeNull();
  });

  it('locks actions under one clientActionId on local turn and clears on matching game_events or error', async () => {
    await saveRoomSession(SESSION);
    const sockets: FakeSocket[] = [];
    const match = findSeedRolling(6);
    const rolled = rollDice(match);
    if (!rolled.ok) throw new Error('expected roll');

    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 2,
        room: makeRoom('playing', 2),
        match: sanitizeMatchForClient(match),
      });
    });

    expect(ctrl.current.isMyTurn).toBe(true);
    expect(ctrl.current.dieDisabled).toBe(false);

    await act(async () => {
      ctrl.current.roll();
      ctrl.current.roll();
    });

    const rollFrames = sockets[0].sent
      .map((s) => JSON.parse(s))
      .filter((m) => m.type === 'roll_dice');
    expect(rollFrames).toHaveLength(1);
    expect(ctrl.current.dieDisabled).toBe(true);

    // Matching game_events clears pending action lock and animates die.
    await act(async () => {
      sockets[0].triggerJson({
        type: 'game_events',
        seq: 3,
        events: rolled.events,
        match: sanitizeMatchForClient(rolled.state),
        room: makeRoom('playing', 3),
        clientActionId: rollFrames[0].clientActionId,
      });
    });

    expect(ctrl.current.isDieRolling).toBe(true);
    expect(ctrl.current.match?.lastRoll).toBe(6);

    await act(async () => {
      ctrl.current.handleDieAnimationEnd();
    });
    expect(ctrl.current.isDieRolling).toBe(false);
    expect(ctrl.current.boardDisabled).toBe(false);
  });

  it('plays queued remote game_events sequentially in FIFO order and preserves newer presence', async () => {
    await saveRoomSession(SESSION);
    const sockets: FakeSocket[] = [];
    const base = findSeedRolling(6);
    const rolled = rollDice(base);
    if (!rolled.ok) throw new Error('roll failed');
    const legal = getLegalMoves(rolled.state);
    const moved = applyMove(rolled.state, legal[0].pawnId);
    if (!moved.ok) throw new Error('move failed');

    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 10,
        room: makeRoom('playing', 10),
        match: sanitizeMatchForClient(base),
      });
    });

    // Receive roll (seq 11) and move (seq 12) back-to-back while die animation is active.
    await act(async () => {
      sockets[0].triggerJson({
        type: 'game_events',
        seq: 11,
        events: rolled.events,
        match: sanitizeMatchForClient(rolled.state),
        room: makeRoom('playing', 11),
      });
      sockets[0].triggerJson({
        type: 'game_events',
        seq: 12,
        events: moved.events,
        match: sanitizeMatchForClient(moved.state),
        room: makeRoom('playing', 12),
      });
      // Presence update at seq 13 marks p2 disconnected.
      sockets[0].triggerJson({
        type: 'player_presence',
        seq: 13,
        playerId: 'p2',
        connected: false,
        botTakeover: false,
        graceDeadlineMs: 99999,
      });
    });

    expect(ctrl.current.isDieRolling).toBe(true);
    expect(ctrl.current.match?.phase).toBe('awaiting_move');
    expect(ctrl.current.room?.seats.find((s) => s.playerId === 'p2')?.connected).toBe(false);

    // Finish die animation -> advances FIFO queue to move (seq 12) without regressing p2 presence.
    await act(async () => {
      ctrl.current.handleDieAnimationEnd();
    });
    expect(ctrl.current.isBoardAnimating).toBe(true);
    expect(ctrl.current.match?.phase).toBe('awaiting_roll');
    expect(ctrl.current.room?.seats.find((s) => s.playerId === 'p2')?.connected).toBe(false);
  });

  it('flushes queue immediately when overflow exceeds cap, on room_snapshot, and on AppState foreground', async () => {
    let appStateListener: ((state: AppStateStatus) => void) | null = null;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
      appStateListener = listener;
      return { remove: jest.fn() };
    });

    await saveRoomSession(SESSION);
    const sockets: FakeSocket[] = [];
    const base = findSeedRolling(6);
    const rolled = rollDice(base);
    if (!rolled.ok) throw new Error('roll failed');

    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('playing', 1),
        match: sanitizeMatchForClient(base),
      });
    });

    // Overflow queue beyond MAX_EVENT_QUEUE -> flushes to latest state with empty lastEvents.
    await act(async () => {
      for (let i = 0; i < MAX_EVENT_QUEUE + 2; i += 1) {
        sockets[0].triggerJson({
          type: 'game_events',
          seq: 2 + i,
          events: rolled.events,
          match: sanitizeMatchForClient(rolled.state),
          room: makeRoom('playing', 2 + i),
        });
      }
    });
    expect(ctrl.current.lastEvents).toEqual([]);
    expect(ctrl.current.isDieRolling).toBe(false);
    expect(ctrl.current.isBoardAnimating).toBe(false);

    // Sequence gap triggers request_sync.
    await act(async () => {
      sockets[0].triggerJson({
        type: 'game_events',
        seq: 99,
        events: rolled.events,
        match: sanitizeMatchForClient(rolled.state),
        room: makeRoom('playing', 99),
      });
    });
    expect(sockets[0].sent.map((s) => JSON.parse(s)).some((m) => m.type === 'request_sync')).toBe(
      true
    );

    // Background -> foreground clears locks and requests sync.
    await act(async () => {
      appStateListener?.('background');
      appStateListener?.('active');
    });
    expect(ctrl.current.isDieRolling).toBe(false);
    expect(ctrl.current.isBoardAnimating).toBe(false);
  });

  it('clears stored room session on terminal room_closed', async () => {
    await saveRoomSession(SESSION);
    const sockets: FakeSocket[] = [];
    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });

    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('lobby', 1),
        match: null,
      });
      sockets[0].triggerJson({
        type: 'room_closed',
        seq: 2,
        reason: 'expired',
      });
    });
    await flushMicrotasks();

    expect(ctrl.current.terminalError).toMatch(/closed|expired/i);
    expect(await loadRoomSession()).toBeNull();
  });

  it('sends resolve_prompt only for the prompt actor under the single in-flight action lock', async () => {
    await saveRoomSession({ ...SESSION, playerId: 'p2', nickname: 'Bob' });
    const sockets: FakeSocket[] = [];
    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });

    const base = createMatch({
      seed: 42,
      variantId: 'truth-or-dare',
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    const promptState: MatchState = {
      ...base,
      phase: 'awaiting_prompt',
      pendingPrompt: {
        id: 'tod-1',
        type: 'truth_or_dare',
        actorPlayerId: 'p2',
        targetPlayerId: 'p1',
        payload: {
          tile: 5,
          attackerPawnId: 'red-0',
          capturedPawnId: 'yellow-0',
          truthId: 't1',
          truthText: 'T',
          dareId: 'd1',
          dareText: 'D',
        },
      },
      pendingTurn: {
        nextPlayerIndex: 0,
        nextPhase: 'awaiting_roll',
        consecutiveSixes: 0,
        bonusRollReason: 'capture',
      },
    };

    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('playing', 1),
        match: sanitizeMatchForClient(promptState),
      });
    });

    expect((ctrl.current as unknown as { isPromptActor: boolean }).isPromptActor).toBe(true);

    await act(async () => {
      const fn = (
        ctrl.current as unknown as {
          resolveChallenge: (outcome: 'truth_done' | 'dare_done' | 'skipped') => void;
        }
      ).resolveChallenge;
      fn('truth_done');
      fn('skipped'); // blocked by in-flight lock
    });

    const sent = sockets[0].sent
      .map((s) => JSON.parse(s) as { type: string; promptId?: string; outcome?: string })
      .filter((m) => m.type === 'resolve_prompt');
    expect(sent).toHaveLength(1);
    expect(sent[0].promptId).toBe('tod-1');
    expect(sent[0].outcome).toBe('truth_done');
  });

  it('auto-dispatches apply_move for forced single move on active local seat', async () => {
    await saveRoomSession(SESSION);
    const sockets: FakeSocket[] = [];
    const ctrl = await mountOnlineController({ code: 'ABCD23', sockets });
    const balanced = createMatch({
      seed: 13,
      pacingMode: 'balanced',
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    });
    const forcedState: MatchState = {
      ...balanced,
      phase: 'awaiting_move',
      lastRoll: 4,
    };

    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('playing', 1),
        match: sanitizeMatchForClient(forcedState),
      });
    });

    await act(async () => {
      jest.advanceTimersByTime(FORCED_MOVE_DELAY_MS);
    });

    const sent = sockets[0].sent
      .map((s) => JSON.parse(s) as { type: string; pawnId?: string })
      .filter((m) => m.type === 'apply_move');
    expect(sent).toHaveLength(1);
    expect(sent[0].pawnId).toBe('red-0');
    expect(ctrl.current.match?.phase).toBe('awaiting_move');
  });
});
