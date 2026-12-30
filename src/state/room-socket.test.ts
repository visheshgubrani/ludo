import type { RoomSnapshot } from '@/protocol';

import {
  HEARTBEAT_INTERVAL_MS,
  HEARTBEAT_TIMEOUT_MS,
  RECONNECT_BACKOFF_MS,
  RoomSocketClient,
  type RoomConnectionStatus,
  type RoomSocketTerminalEvent,
  type SocketLike,
} from './room-socket';

class FakeSocket implements SocketLike {
  readonly url: string;
  readonly sent: string[] = [];
  readyState = 0;
  closedWith: { code?: number; reason?: string } | null = null;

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
    this.closedWith = { code, reason };
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }

  triggerOpen(): void {
    this.readyState = 1;
    this.onopen?.();
  }

  triggerMessage(data: unknown): void {
    this.onmessage?.({ data: typeof data === 'string' ? data : JSON.stringify(data) });
  }

  triggerClose(code?: number, reason?: string): void {
    this.readyState = 3;
    this.onclose?.({ code, reason });
  }
}

function makeSnapshot(seq = 1): RoomSnapshot {
  return {
    code: 'ABCD23',
    status: 'lobby',
    maxPlayers: 2,
    variantId: 'classic',
    pacingMode: 'classic',
    hostPlayerId: 'p1',
    seq,
    promptDeadlineMs: null,
    seats: [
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
    ],
  };
}

describe('RoomSocketClient', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('authenticates via first message without embedding token in URL and connects on snapshot', () => {
    const sockets: FakeSocket[] = [];
    const statuses: RoomConnectionStatus[] = [];
    const received: string[] = [];

    const client = new RoomSocketClient({
      url: 'ws://localhost:8787/rooms/ABCD23/ws',
      sessionToken: 'tok-secret-123',
      socketFactory: (url) => {
        const ws = new FakeSocket(url);
        sockets.push(ws);
        return ws;
      },
      onStatusChange: (status) => statuses.push(status),
      onMessage: (msg) => received.push(msg.type),
      onTerminal: jest.fn(),
    });

    client.connect();
    expect(sockets).toHaveLength(1);
    expect(sockets[0].url).not.toContain('tok-secret-123');
    expect(statuses).toEqual(['connecting']);

    sockets[0].triggerOpen();
    expect(statuses).toEqual(['connecting', 'authenticating']);
    expect(JSON.parse(sockets[0].sent[0])).toEqual({
      type: 'auth',
      sessionToken: 'tok-secret-123',
    });

    sockets[0].triggerMessage({
      type: 'room_snapshot',
      seq: 1,
      room: makeSnapshot(1),
      match: null,
    });
    expect(statuses).toEqual(['connecting', 'authenticating', 'connected']);
    expect(received).toEqual(['room_snapshot']);
    client.disconnect();
  });

  it('sends ping heartbeats and reconnects when pong times out', () => {
    const sockets: FakeSocket[] = [];
    const client = new RoomSocketClient({
      url: 'ws://localhost:8787/rooms/ABCD23/ws',
      sessionToken: 'tok',
      socketFactory: (url) => {
        const ws = new FakeSocket(url);
        sockets.push(ws);
        return ws;
      },
      onStatusChange: jest.fn(),
      onMessage: jest.fn(),
      onTerminal: jest.fn(),
    });

    client.connect();
    sockets[0].triggerOpen();
    sockets[0].triggerMessage({
      type: 'room_snapshot',
      seq: 1,
      room: makeSnapshot(1),
      match: null,
    });

    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    expect(sockets[0].sent).toContain('{"type":"ping"}');

    // Reply with pong once -> socket stays open.
    sockets[0].triggerMessage('{"type":"pong"}');
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(sockets).toHaveLength(1);

    // Next ping gets no pong -> closes socket and schedules reconnect.
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS);
    jest.advanceTimersByTime(HEARTBEAT_TIMEOUT_MS);
    expect(sockets[0].closedWith).not.toBeNull();

    jest.advanceTimersByTime(RECONNECT_BACKOFF_MS[0]);
    expect(sockets).toHaveLength(2);
    client.disconnect();
  });

  it('uses exponential backoff on transient closes and ignores stale socket callbacks', () => {
    const sockets: FakeSocket[] = [];
    const received: string[] = [];
    const client = new RoomSocketClient({
      url: 'ws://localhost:8787/rooms/ABCD23/ws',
      sessionToken: 'tok',
      socketFactory: (url) => {
        const ws = new FakeSocket(url);
        sockets.push(ws);
        return ws;
      },
      onStatusChange: jest.fn(),
      onMessage: (msg) => received.push(msg.type),
      onTerminal: jest.fn(),
    });

    client.connect();
    sockets[0].triggerClose(1006, 'dropped');
    jest.advanceTimersByTime(RECONNECT_BACKOFF_MS[0] - 1);
    expect(sockets).toHaveLength(1);
    jest.advanceTimersByTime(1);
    expect(sockets).toHaveLength(2);

    // Late message from stale socket 0 must be ignored.
    sockets[0].triggerMessage({ type: 'room_updated', seq: 9, room: makeSnapshot(9) });
    expect(received).toEqual([]);

    sockets[1].triggerClose(1006, 'dropped_again');
    jest.advanceTimersByTime(RECONNECT_BACKOFF_MS[1] - 1);
    expect(sockets).toHaveLength(2);
    jest.advanceTimersByTime(1);
    expect(sockets).toHaveLength(3);

    // Successful auth resets backoff to step 0.
    sockets[2].triggerOpen();
    sockets[2].triggerMessage({
      type: 'room_snapshot',
      seq: 2,
      room: makeSnapshot(2),
      match: null,
    });
    sockets[2].triggerClose(1006, 'transient');
    jest.advanceTimersByTime(RECONNECT_BACKOFF_MS[0]);
    expect(sockets).toHaveLength(4);
    client.disconnect();
  });

  it.each([
    [
      'room_closed message',
      (ws: FakeSocket) => ws.triggerMessage({ type: 'room_closed', seq: 5, reason: 'expired' }),
      { reason: 'room_closed', closedReason: 'expired' },
    ],
    [
      'INVALID_TOKEN error message',
      (ws: FakeSocket) =>
        ws.triggerMessage({ type: 'error', code: 'INVALID_TOKEN', message: 'Bad token' }),
      { reason: 'invalid_token' },
    ],
    [
      'close code 4001',
      (ws: FakeSocket) => ws.triggerClose(4001, 'invalid_token'),
      { reason: 'invalid_token' },
    ],
    [
      'close code 4004',
      (ws: FakeSocket) => ws.triggerClose(4004, 'room_not_found'),
      { reason: 'room_not_found' },
    ],
    [
      'replaced_by_reconnect close',
      (ws: FakeSocket) => ws.triggerClose(1000, 'replaced_by_reconnect'),
      { reason: 'replaced' },
    ],
  ])('halts reconnect and emits terminal event on %s', (_label, trigger, expected) => {
    const sockets: FakeSocket[] = [];
    const terminal: RoomSocketTerminalEvent[] = [];

    const client = new RoomSocketClient({
      url: 'ws://localhost:8787/rooms/ABCD23/ws',
      sessionToken: 'tok',
      socketFactory: (url) => {
        const ws = new FakeSocket(url);
        sockets.push(ws);
        return ws;
      },
      onStatusChange: jest.fn(),
      onMessage: jest.fn(),
      onTerminal: (event) => terminal.push(event),
    });

    client.connect();
    sockets[0].triggerOpen();
    trigger(sockets[0]);

    expect(terminal).toEqual([expect.objectContaining(expected)]);
    jest.advanceTimersByTime(60_000);
    expect(sockets).toHaveLength(1);
  });

  it('pauses timers cleanly and allows immediate reconnectNow', () => {
    const sockets: FakeSocket[] = [];
    const client = new RoomSocketClient({
      url: 'ws://localhost:8787/rooms/ABCD23/ws',
      sessionToken: 'tok',
      socketFactory: (url) => {
        const ws = new FakeSocket(url);
        sockets.push(ws);
        return ws;
      },
      onStatusChange: jest.fn(),
      onMessage: jest.fn(),
      onTerminal: jest.fn(),
    });

    client.connect();
    sockets[0].triggerOpen();
    sockets[0].triggerMessage({
      type: 'room_snapshot',
      seq: 1,
      room: makeSnapshot(1),
      match: null,
    });

    client.pauseTimers();
    jest.advanceTimersByTime(HEARTBEAT_INTERVAL_MS * 3);
    expect(sockets[0].sent).not.toContain('{"type":"ping"}');

    client.reconnectNow();
    expect(sockets).toHaveLength(2);
    client.disconnect();
  });
});
