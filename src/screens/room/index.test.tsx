import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen, userEvent } from '@testing-library/react-native';
import { Share } from 'react-native';

import { FINISH_PROGRESS, createMatch, type MatchState } from '@/engine';
import { sanitizeMatchForClient, type RoomSeat, type RoomSnapshot } from '@/protocol';
import type { SocketLike } from '@/state/room-socket';
import { SettingsProvider } from '@/state/settings-context';
import {
  loadRoomSession,
  saveRoomSession,
  type StoredRoomSession,
} from '@/storage/room-session-storage';

import { RoomScreen } from './index';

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

class FakeSocket implements SocketLike {
  readonly sent: string[] = [];
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null = null;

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

const HOST_SESSION: StoredRoomSession = {
  version: 1,
  code: 'ABCD23',
  playerId: 'p1',
  sessionToken: 'tok-host',
  nickname: 'Alice',
};

const GUEST_SESSION: StoredRoomSession = {
  version: 1,
  code: 'ABCD23',
  playerId: 'p2',
  sessionToken: 'tok-guest',
  nickname: 'Bob',
};

function makeSeats(guestReady = false): RoomSeat[] {
  return [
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
      ready: guestReady,
      connected: true,
      botTakeover: false,
      graceDeadlineMs: null,
    },
  ];
}

function makeRoom(status: RoomSnapshot['status'], seq: number, guestReady = true): RoomSnapshot {
  return {
    code: 'ABCD23',
    status,
    maxPlayers: 2,
    variantId: 'classic',
    hostPlayerId: 'p1',
    seats: makeSeats(guestReady),
    seq,
    promptDeadlineMs: null,
  };
}

function makeMatch(): MatchState {
  return sanitizeMatchForClient(
    createMatch({
      seed: 100,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
      ],
    })
  );
}

describe('RoomScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockPush.mockClear();
    mockReplace.mockClear();
    jest.restoreAllMocks();
  });

  it('renders waiting room for host, enforces ready check before start, shares code, and leaves cleanly', async () => {
    const shareSpy = jest
      .spyOn(Share, 'share')
      .mockResolvedValue({ action: 'sharedAction', activityType: undefined });
    await saveRoomSession(HOST_SESSION);
    const sockets: FakeSocket[] = [];
    const user = userEvent.setup();

    await render(
      <SettingsProvider>
        <RoomScreen
          code="ABCD23"
          serverUrl="http://localhost:8787"
          socketFactory={() => {
            const ws = new FakeSocket();
            sockets.push(ws);
            return ws;
          }}
        />
      </SettingsProvider>
    );

    await screen.findByTestId('room-loading');
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('lobby', 1, false),
        match: null,
      });
    });

    expect(await screen.findByTestId('room-waiting-view')).toBeOnTheScreen();
    expect(screen.getByTestId('room-code-text')).toHaveTextContent('ABCD23');
    expect(screen.getByRole('button', { name: 'Start Match' })).toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Share room code' }));
    expect(shareSpy).toHaveBeenCalledWith({
      message: expect.stringContaining('ABCD23'),
    });

    // Guest marks ready -> Start Match enables.
    await act(async () => {
      sockets[0].triggerJson({
        type: 'room_updated',
        seq: 2,
        room: makeRoom('lobby', 2, true),
      });
    });
    expect(screen.getByRole('button', { name: 'Start Match' })).not.toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Leave room' }));
    expect(await loadRoomSession()).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/',
      params: { skipAutoResume: '1' },
    });
  });

  it('lets non-host toggle Ready and displays reconnecting banner on socket drop', async () => {
    await saveRoomSession(GUEST_SESSION);
    const sockets: FakeSocket[] = [];
    const user = userEvent.setup();

    await render(
      <SettingsProvider>
        <RoomScreen
          code="ABCD23"
          serverUrl="http://localhost:8787"
          socketFactory={() => {
            const ws = new FakeSocket();
            sockets.push(ws);
            return ws;
          }}
        />
      </SettingsProvider>
    );

    await screen.findByTestId('room-loading');
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 1,
        room: makeRoom('lobby', 1, false),
        match: null,
      });
    });

    await user.press(await screen.findByRole('button', { name: 'Mark Ready' }));
    expect(sockets[0].sent.map((s) => JSON.parse(s))).toContainEqual({
      type: 'set_ready',
      ready: true,
    });

    await act(async () => {
      sockets[0].triggerClose(1006, 'dropped');
    });
    expect(screen.getByTestId('room-reconnecting-banner')).toBeOnTheScreen();
  });

  it('renders synced playing match, opens Settings without dropping socket, and shows Podium without Play Again on finish', async () => {
    await saveRoomSession(HOST_SESSION);
    const sockets: FakeSocket[] = [];
    const user = userEvent.setup();
    const match = makeMatch();

    await render(
      <SettingsProvider>
        <RoomScreen
          code="ABCD23"
          serverUrl="http://localhost:8787"
          socketFactory={() => {
            const ws = new FakeSocket();
            sockets.push(ws);
            return ws;
          }}
        />
      </SettingsProvider>
    );

    await screen.findByTestId('room-loading');
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 2,
        room: makeRoom('playing', 2),
        match,
      });
    });

    expect(await screen.findByTestId('room-match-view')).toBeOnTheScreen();
    expect(screen.getByText('You')).toBeOnTheScreen();
    expect(screen.getByTestId('tactile-die')).not.toBeDisabled();

    await user.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(mockPush).toHaveBeenCalledWith('/settings');
    expect(sockets[0].readyState).toBe(1);

    const finished: MatchState = {
      ...match,
      phase: 'finished',
      turnCount: 25,
      rankings: ['p1', 'p2'],
      pawns: match.pawns.map((pawn) =>
        pawn.playerId === 'p1' ? { ...pawn, progress: FINISH_PROGRESS } : pawn
      ),
    };
    await act(async () => {
      sockets[0].triggerJson({
        type: 'room_snapshot',
        seq: 3,
        room: makeRoom('finished', 3),
        match: finished,
      });
    });

    expect(await screen.findByText('Alice Wins!')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Play Again' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Back to Lobby' }));
    expect(await loadRoomSession()).toBeNull();
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/',
      params: { skipAutoResume: '1' },
    });
  });

  it('shows terminal banner when room closes and lets player return to Lobby', async () => {
    await saveRoomSession(HOST_SESSION);
    const sockets: FakeSocket[] = [];
    const user = userEvent.setup();

    await render(
      <SettingsProvider>
        <RoomScreen
          code="ABCD23"
          serverUrl="http://localhost:8787"
          socketFactory={() => {
            const ws = new FakeSocket();
            sockets.push(ws);
            return ws;
          }}
        />
      </SettingsProvider>
    );

    await screen.findByTestId('room-loading');
    await act(async () => {
      sockets[0].triggerOpen();
      sockets[0].triggerJson({
        type: 'room_closed',
        seq: 4,
        reason: 'expired',
      });
    });

    expect(await screen.findByTestId('room-terminal-card')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Back to Lobby' }));
    expect(mockReplace).toHaveBeenCalledWith({
      pathname: '/',
      params: { skipAutoResume: '1' },
    });
  });
});
