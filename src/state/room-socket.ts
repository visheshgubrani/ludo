import {
  type ClientMessage,
  type ServerMessage,
  parseServerMessage,
} from '@/protocol';

export const HEARTBEAT_INTERVAL_MS = 20_000;
export const HEARTBEAT_TIMEOUT_MS = 8_000;
export const RECONNECT_BACKOFF_MS = [500, 1_000, 2_000, 4_000, 8_000] as const;

export type RoomConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'authenticating'
  | 'connected'
  | 'reconnecting'
  | 'closed';

export type RoomSocketTerminalEvent =
  | { readonly reason: 'room_closed'; readonly closedReason: 'empty' | 'expired' | 'all_disconnected' }
  | { readonly reason: 'invalid_token' }
  | { readonly reason: 'room_not_found' }
  | { readonly reason: 'replaced' };

export interface SocketLike {
  readonly readyState: number;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: (() => void) | null;
  onclose: ((event: { code?: number; reason?: string }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type SocketFactory = (url: string) => SocketLike;

export interface RoomSocketClientOptions {
  readonly url: string;
  readonly sessionToken: string;
  readonly socketFactory?: SocketFactory;
  readonly onStatusChange: (status: RoomConnectionStatus) => void;
  readonly onMessage: (message: ServerMessage) => void;
  readonly onTerminal: (event: RoomSocketTerminalEvent) => void;
}

const WS_OPEN = 1;
const PING_FRAME = '{"type":"ping"}';
const PONG_FRAME = '{"type":"pong"}';

function defaultSocketFactory(url: string): SocketLike {
  return new WebSocket(url) as unknown as SocketLike;
}

export class RoomSocketClient {
  private readonly url: string;
  private readonly sessionToken: string;
  private readonly socketFactory: SocketFactory;
  private readonly onStatusChange: (status: RoomConnectionStatus) => void;
  private readonly onMessage: (message: ServerMessage) => void;
  private readonly onTerminal: (event: RoomSocketTerminalEvent) => void;

  private socket: SocketLike | null = null;
  private generation = 0;
  private status: RoomConnectionStatus = 'idle';
  private stopped = false;
  private authenticated = false;
  private backoffIndex = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setTimeout> | null = null;
  private pongTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: RoomSocketClientOptions) {
    this.url = options.url;
    this.sessionToken = options.sessionToken;
    this.socketFactory = options.socketFactory ?? defaultSocketFactory;
    this.onStatusChange = options.onStatusChange;
    this.onMessage = options.onMessage;
    this.onTerminal = options.onTerminal;
  }

  getConnectionStatus(): RoomConnectionStatus {
    return this.status;
  }

  connect(): void {
    this.stopped = false;
    if (this.socket !== null) {
      return;
    }
    this.openSocket(false);
  }

  reconnectNow(): void {
    if (this.stopped) {
      return;
    }
    this.clearTimers();
    this.detachAndCloseSocket();
    this.openSocket(true);
  }

  pauseTimers(): void {
    this.clearTimers();
  }

  resumeHeartbeat(): void {
    if (this.stopped || !this.authenticated || this.socket === null) {
      return;
    }
    this.scheduleHeartbeat(this.generation);
  }

  send(message: Exclude<ClientMessage, { type: 'auth' }>): boolean {
    if (this.stopped || !this.authenticated || this.socket === null) {
      return false;
    }
    if (this.socket.readyState !== WS_OPEN) {
      return false;
    }
    try {
      this.socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  disconnect(): void {
    this.stopped = true;
    this.authenticated = false;
    this.clearTimers();
    this.detachAndCloseSocket();
    this.setStatus('closed');
  }

  private setStatus(next: RoomConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    this.onStatusChange(next);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.heartbeatTimer !== null) {
      clearTimeout(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    if (this.pongTimer !== null) {
      clearTimeout(this.pongTimer);
      this.pongTimer = null;
    }
  }

  private detachAndCloseSocket(): void {
    const current = this.socket;
    this.socket = null;
    this.authenticated = false;
    this.generation += 1;
    if (current !== null) {
      current.onopen = null;
      current.onmessage = null;
      current.onerror = null;
      current.onclose = null;
      try {
        current.close(1000, 'client_disconnect');
      } catch {
        // Ignore errors from already-closed sockets.
      }
    }
  }

  private openSocket(isReconnect: boolean): void {
    this.clearTimers();
    this.authenticated = false;
    this.setStatus(isReconnect ? 'reconnecting' : 'connecting');

    const gen = this.generation + 1;
    this.generation = gen;
    let ws: SocketLike;
    try {
      ws = this.socketFactory(this.url);
    } catch {
      this.scheduleReconnect(gen);
      return;
    }
    this.socket = ws;

    ws.onopen = () => {
      if (this.stopped || gen !== this.generation) {
        return;
      }
      this.setStatus('authenticating');
      try {
        ws.send(JSON.stringify({ type: 'auth', sessionToken: this.sessionToken } satisfies ClientMessage));
      } catch {
        this.handleTransientDrop(gen);
      }
    };

    ws.onmessage = (event) => {
      if (this.stopped || gen !== this.generation) {
        return;
      }
      if (typeof event.data !== 'string') {
        return;
      }
      if (event.data === PONG_FRAME) {
        if (this.pongTimer !== null) {
          clearTimeout(this.pongTimer);
          this.pongTimer = null;
        }
        return;
      }

      const parsed = parseServerMessage(event.data);
      if (!parsed.ok) {
        return;
      }
      const message = parsed.value;

      if (message.type === 'room_snapshot' && !this.authenticated) {
        this.authenticated = true;
        this.backoffIndex = 0;
        this.setStatus('connected');
        this.scheduleHeartbeat(gen);
      }

      if (message.type === 'room_closed') {
        this.finishTerminal({ reason: 'room_closed', closedReason: message.reason });
        return;
      }

      if (message.type === 'error') {
        if (message.code === 'INVALID_TOKEN') {
          this.finishTerminal({ reason: 'invalid_token' });
          return;
        }
        if (message.code === 'ROOM_NOT_FOUND') {
          this.finishTerminal({ reason: 'room_not_found' });
          return;
        }
      }

      this.onMessage(message);
    };

    ws.onerror = () => {
      if (this.stopped || gen !== this.generation) {
        return;
      }
      // Close event normally follows; schedule reconnect only if socket is already gone.
      if (ws.readyState !== WS_OPEN && ws.readyState !== 0) {
        this.handleTransientDrop(gen);
      }
    };

    ws.onclose = (event) => {
      if (this.stopped || gen !== this.generation) {
        return;
      }
      this.clearTimers();
      this.socket = null;
      this.authenticated = false;

      if (event?.code === 4001) {
        this.finishTerminal({ reason: 'invalid_token' });
        return;
      }
      if (event?.code === 4004) {
        this.finishTerminal({ reason: 'room_not_found' });
        return;
      }
      if (event?.code === 1000 && event.reason === 'replaced_by_reconnect') {
        this.finishTerminal({ reason: 'replaced' });
        return;
      }
      if (event?.code === 1000 && event.reason === 'left_room') {
        this.stopped = true;
        this.setStatus('closed');
        return;
      }

      this.scheduleReconnect(gen);
    };
  }

  private scheduleHeartbeat(gen: number): void {
    if (this.heartbeatTimer !== null) {
      clearTimeout(this.heartbeatTimer);
    }
    this.heartbeatTimer = setTimeout(() => {
      this.heartbeatTimer = null;
      if (this.stopped || gen !== this.generation || this.socket === null) {
        return;
      }
      try {
        this.socket.send(PING_FRAME);
      } catch {
        this.handleTransientDrop(gen);
        return;
      }
      if (this.pongTimer !== null) {
        clearTimeout(this.pongTimer);
      }
      this.pongTimer = setTimeout(() => {
        this.pongTimer = null;
        if (this.stopped || gen !== this.generation) {
          return;
        }
        this.handleTransientDrop(gen);
      }, HEARTBEAT_TIMEOUT_MS);
      this.scheduleHeartbeat(gen);
    }, HEARTBEAT_INTERVAL_MS);
  }

  private handleTransientDrop(gen: number): void {
    if (this.stopped || gen !== this.generation) {
      return;
    }
    this.clearTimers();
    this.detachAndCloseSocket();
    this.scheduleReconnect(this.generation);
  }

  private scheduleReconnect(gen: number): void {
    if (this.stopped || gen !== this.generation) {
      return;
    }
    const delayMs =
      RECONNECT_BACKOFF_MS[Math.min(this.backoffIndex, RECONNECT_BACKOFF_MS.length - 1)];
    this.backoffIndex = Math.min(this.backoffIndex + 1, RECONNECT_BACKOFF_MS.length - 1);
    this.setStatus('reconnecting');
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped || gen !== this.generation) {
        return;
      }
      this.openSocket(true);
    }, delayMs);
  }

  private finishTerminal(event: RoomSocketTerminalEvent): void {
    if (this.stopped) {
      return;
    }
    this.stopped = true;
    this.clearTimers();
    this.detachAndCloseSocket();
    this.setStatus('closed');
    this.onTerminal(event);
  }
}
