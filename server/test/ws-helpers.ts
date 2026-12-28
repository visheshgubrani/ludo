import { SELF } from 'cloudflare:test';
import type {
  CreateRoomResponse,
  JoinRoomResponse,
  ServerMessage,
} from '../../src/protocol';

export interface TestWsClient {
  readonly ws: WebSocket;
  readonly messages: ServerMessage[];
  send: (payload: unknown) => void;
  nextMessage: <T extends ServerMessage['type'] = ServerMessage['type']>(
    predicate?: (msg: ServerMessage) => boolean,
    timeoutMs?: number
  ) => Promise<Extract<ServerMessage, { type: T }>>;
  waitForClose: (timeoutMs?: number) => Promise<{ code: number; reason: string }>;
  close: () => void;
}

export async function createHttpRoom(
  nickname = 'Host',
  maxPlayers: 2 | 3 | 4 = 2,
  variantId = 'classic'
): Promise<CreateRoomResponse> {
  const res = await SELF.fetch('https://example.com/rooms', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname, maxPlayers, variantId }),
  });
  if (res.status !== 201) {
    throw new Error(`createRoom failed: ${res.status}`);
  }
  return (await res.json()) as CreateRoomResponse;
}

export async function joinHttpRoom(code: string, nickname = 'Guest'): Promise<JoinRoomResponse> {
  const res = await SELF.fetch(`https://example.com/rooms/${code}/join`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ nickname }),
  });
  if (res.status !== 200) {
    throw new Error(`joinRoom failed: ${res.status}`);
  }
  return (await res.json()) as JoinRoomResponse;
}

export async function openWsClient(code: string): Promise<TestWsClient> {
  const res = await SELF.fetch(`https://example.com/rooms/${code}/ws`, {
    headers: { Upgrade: 'websocket' },
  });
  if (res.status !== 101 || !res.webSocket) {
    throw new Error(`WS upgrade failed: ${res.status}`);
  }
  const ws = res.webSocket;
  const messages: ServerMessage[] = [];
  const waiters: Array<{
    predicate: (msg: ServerMessage) => boolean;
    resolve: (msg: ServerMessage) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  }> = [];
  let closed: { code: number; reason: string } | null = null;
  const closeWaiters: Array<(event: { code: number; reason: string }) => void> = [];

  ws.addEventListener('message', (event) => {
    const raw = typeof event.data === 'string' ? event.data : new TextDecoder().decode(event.data);
    const parsed = JSON.parse(raw) as ServerMessage;
    const waiterIdx = waiters.findIndex((w) => w.predicate(parsed));
    if (waiterIdx !== -1) {
      const [waiter] = waiters.splice(waiterIdx, 1);
      clearTimeout(waiter.timer);
      waiter.resolve(parsed);
      return;
    }
    messages.push(parsed);
  });

  ws.addEventListener('close', (event) => {
    closed = { code: event.code, reason: event.reason };
    while (closeWaiters.length > 0) {
      closeWaiters.shift()!(closed);
    }
  });

  ws.accept();

  return {
    ws,
    messages,
    send(payload: unknown) {
      ws.send(JSON.stringify(payload));
    },
    nextMessage<T extends ServerMessage['type'] = ServerMessage['type']>(
      predicate: (msg: ServerMessage) => boolean = () => true,
      timeoutMs = 2000
    ) {
      const existingIdx = messages.findIndex(predicate);
      if (existingIdx !== -1) {
        const [msg] = messages.splice(existingIdx, 1);
        return Promise.resolve(msg as Extract<ServerMessage, { type: T }>);
      }
      return new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
        const timer = setTimeout(() => {
          const idx = waiters.findIndex((w) => w.timer === timer);
          if (idx !== -1) {
            waiters.splice(idx, 1);
          }
          reject(new Error(`Timed out waiting for WS message after ${timeoutMs}ms`));
        }, timeoutMs);
        waiters.push({
          predicate,
          resolve: (msg) => resolve(msg as Extract<ServerMessage, { type: T }>),
          reject,
          timer,
        });
      });
    },
    waitForClose(timeoutMs = 2000) {
      if (closed !== null) {
        return Promise.resolve(closed);
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          reject(new Error(`Timed out waiting for WS close after ${timeoutMs}ms`));
        }, timeoutMs);
        closeWaiters.push((event) => {
          clearTimeout(timer);
          resolve(event);
        });
      });
    },
    close() {
      try {
        ws.close(1000, 'test_done');
      } catch {
        // ignore already closed
      }
    },
  };
}
