import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import type { GameEvent, MatchState, PlayerState } from '@/engine';
import { useMatchFeedback } from '@/feedback/sound-haptics';
import {
  type RoomSeat,
  type RoomSnapshot,
  type ServerMessage,
  normalizeRoomCode,
} from '@/protocol';
import {
  type StoredRoomSession,
  clearRoomSession,
  loadRoomSession,
} from '@/storage/room-session-storage';

import { BOARD_WATCHDOG_MS, DIE_WATCHDOG_MS } from './match-controller';
import { resolveRoomServerUrl, toRoomWebSocketUrl } from './room-api';
import {
  RoomSocketClient,
  type RoomConnectionStatus,
  type RoomSocketTerminalEvent,
  type SocketFactory,
} from './room-socket';
import { useSettings } from './settings-context';

export const MAX_EVENT_QUEUE = 4;

export interface UseOnlineRoomControllerOptions {
  readonly code: string;
  readonly isFocused: boolean;
  readonly serverUrl?: string;
  readonly socketFactory?: SocketFactory;
}

export interface OnlineRoomController {
  readonly hydrated: boolean;
  readonly session: StoredRoomSession | null;
  readonly room: RoomSnapshot | null;
  readonly match: MatchState | null;
  readonly lastEvents: readonly GameEvent[];
  readonly connectionStatus: RoomConnectionStatus;
  readonly isDieRolling: boolean;
  readonly isBoardAnimating: boolean;
  readonly rollNonce: number;
  readonly activePlayer: PlayerState | null;
  readonly localSeat: RoomSeat | null;
  readonly isMyTurn: boolean;
  readonly dieDisabled: boolean;
  readonly boardDisabled: boolean;
  readonly actionError: string | null;
  readonly terminalError: string | null;
  readonly toggleReady: () => void;
  readonly startMatch: () => void;
  readonly roll: () => void;
  readonly selectPawn: (pawnId: string) => void;
  readonly leaveRoom: () => Promise<void>;
  readonly handleDieAnimationEnd: () => void;
  readonly handleBoardAnimationStateChange: (animating: boolean) => void;
}

interface QueuedGameEvents {
  readonly seq: number;
  readonly events: readonly GameEvent[];
  readonly match: MatchState;
  readonly room: RoomSnapshot;
}

function terminalMessage(event: RoomSocketTerminalEvent): string {
  switch (event.reason) {
    case 'room_closed':
      return event.closedReason === 'expired'
        ? 'This room closed after being idle.'
        : event.closedReason === 'all_disconnected'
          ? 'This room closed because all players disconnected.'
          : 'This room was closed.';
    case 'invalid_token':
      return 'Your session expired. Please rejoin or create a new room.';
    case 'room_not_found':
      return 'This room no longer exists.';
    case 'replaced':
      return 'You connected to this room from another session.';
  }
}

function nextClientActionId(counter: number): string {
  return `act-${Date.now().toString(36)}-${counter}`;
}

export function useOnlineRoomController({
  code,
  isFocused,
  serverUrl,
  socketFactory,
}: UseOnlineRoomControllerOptions): OnlineRoomController {
  const { settings } = useSettings();
  const playEvents = useMatchFeedback(settings.soundEnabled, settings.hapticsEnabled);
  const normalizedCode = normalizeRoomCode(code);

  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<StoredRoomSession | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [lastEvents, setLastEvents] = useState<readonly GameEvent[]>([]);
  const [connectionStatus, setConnectionStatus] = useState<RoomConnectionStatus>('idle');
  const [isDieRolling, setIsDieRolling] = useState(false);
  const [isBoardAnimating, setIsBoardAnimating] = useState(false);
  const [rollNonce, setRollNonce] = useState(0);
  const [actionError, setActionError] = useState<string | null>(null);
  const [terminalError, setTerminalError] = useState<string | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);

  const clientRef = useRef<RoomSocketClient | null>(null);
  const sessionRef = useRef<StoredRoomSession | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  const lastSeqRef = useRef<number>(-1);
  const latestRoomSeqRef = useRef<number>(-1);
  const queueRef = useRef<QueuedGameEvents[]>([]);
  const dieRollingRef = useRef(false);
  const boardAnimatingRef = useRef(false);
  const pendingActionRef = useRef<string | null>(null);
  const actionCounterRef = useRef(0);
  const appActiveRef = useRef(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );
  const playEventsRef = useRef(playEvents);
  const serverUrlRef = useRef(serverUrl);
  const socketFactoryRef = useRef(socketFactory);
  const dieWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boardWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const advanceQueueRef = useRef<() => void>(() => {});

  useEffect(() => {
    playEventsRef.current = playEvents;
  }, [playEvents]);

  useEffect(() => {
    serverUrlRef.current = serverUrl;
    socketFactoryRef.current = socketFactory;
  }, [serverUrl, socketFactory]);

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

  const setPendingAction = useCallback((id: string | null) => {
    pendingActionRef.current = id;
    setPendingActionId(id);
  }, []);

  const unlockAnimationsAndFlush = useCallback(
    (nextMatch?: MatchState | null) => {
      clearWatchdogs();
      queueRef.current = [];
      dieRollingRef.current = false;
      boardAnimatingRef.current = false;
      setIsDieRolling(false);
      setIsBoardAnimating(false);
      setLastEvents([]);
      if (nextMatch !== undefined) {
        setMatch(nextMatch);
      }
    },
    [clearWatchdogs]
  );

  const playQueuedItem = useCallback(
    (item: QueuedGameEvents) => {
      const hasRoll = item.events.some((event) => event.type === 'dice_rolled');
      const hasMove = item.events.some((event) => event.type === 'pawn_moved');

      setMatch(item.match);
      setLastEvents(item.events);
      playEventsRef.current(item.events);

      if (hasRoll) {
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
          advanceQueueRef.current();
        }, DIE_WATCHDOG_MS);
        return;
      }

      if (hasMove) {
        boardAnimatingRef.current = true;
        setIsBoardAnimating(true);
        if (boardWatchdogRef.current !== null) {
          clearTimeout(boardWatchdogRef.current);
        }
        boardWatchdogRef.current = setTimeout(() => {
          boardWatchdogRef.current = null;
          boardAnimatingRef.current = false;
          setIsBoardAnimating(false);
          advanceQueueRef.current();
        }, BOARD_WATCHDOG_MS);
      }
    },
    []
  );

  const advanceQueue = useCallback(() => {
    if (dieRollingRef.current || boardAnimatingRef.current) {
      return;
    }
    const next = queueRef.current.shift();
    if (!next) {
      return;
    }
    playQueuedItem(next);
  }, [playQueuedItem]);

  useEffect(() => {
    advanceQueueRef.current = advanceQueue;
  }, [advanceQueue]);

  const handleDieAnimationEnd = useCallback(() => {
    if (dieWatchdogRef.current !== null) {
      clearTimeout(dieWatchdogRef.current);
      dieWatchdogRef.current = null;
    }
    dieRollingRef.current = false;
    setIsDieRolling(false);
    advanceQueue();
  }, [advanceQueue]);

  const handleBoardAnimationStateChange = useCallback(
    (animating: boolean) => {
      if (!animating && boardWatchdogRef.current !== null) {
        clearTimeout(boardWatchdogRef.current);
        boardWatchdogRef.current = null;
      }
      boardAnimatingRef.current = animating;
      setIsBoardAnimating(animating);
      if (!animating) {
        advanceQueue();
      }
    },
    [advanceQueue]
  );

  const applyRoomIfNewer = useCallback((nextRoom: RoomSnapshot) => {
    if (nextRoom.seq <= latestRoomSeqRef.current) {
      return;
    }
    latestRoomSeqRef.current = nextRoom.seq;
    roomRef.current = nextRoom;
    setRoom(nextRoom);
  }, []);

  const handleServerMessage = useCallback(
    (message: ServerMessage) => {
      if (message.type === 'error') {
        if (
          message.clientActionId !== undefined &&
          message.clientActionId === pendingActionRef.current
        ) {
          setPendingAction(null);
        }
        setActionError(message.message);
        return;
      }

      if (message.type === 'room_closed') {
        return;
      }

      if (message.type === 'room_snapshot') {
        lastSeqRef.current = message.seq;
        latestRoomSeqRef.current = message.room.seq;
        roomRef.current = message.room;
        setRoom(message.room);
        setActionError(null);
        setPendingAction(null);
        unlockAnimationsAndFlush(message.match);
        return;
      }

      if (lastSeqRef.current >= 0 && message.seq <= lastSeqRef.current) {
        return;
      }

      if (lastSeqRef.current >= 0 && message.seq > lastSeqRef.current + 1) {
        clientRef.current?.send({ type: 'request_sync' });
        return;
      }

      lastSeqRef.current = message.seq;

      if (message.type === 'room_updated') {
        applyRoomIfNewer(message.room);
        return;
      }

      if (message.type === 'player_presence') {
        const current = roomRef.current;
        if (current) {
          const updated: RoomSnapshot = {
            ...current,
            seq: message.seq,
            seats: current.seats.map((seat) =>
              seat.playerId === message.playerId
                ? {
                    ...seat,
                    connected: message.connected,
                    botTakeover: message.botTakeover,
                    graceDeadlineMs: message.graceDeadlineMs,
                  }
                : seat
            ),
          };
          applyRoomIfNewer(updated);
        }
        return;
      }

      if (message.type === 'match_started') {
        applyRoomIfNewer(message.room);
        setActionError(null);
        setPendingAction(null);
        unlockAnimationsAndFlush(message.match);
        return;
      }

      if (message.type === 'game_events') {
        if (
          message.clientActionId !== undefined &&
          message.clientActionId === pendingActionRef.current
        ) {
          setPendingAction(null);
        }
        setActionError(null);
        applyRoomIfNewer(message.room);

        const item: QueuedGameEvents = {
          seq: message.seq,
          events: message.events,
          match: message.match,
          room: message.room,
        };

        if (!dieRollingRef.current && !boardAnimatingRef.current && queueRef.current.length === 0) {
          playQueuedItem(item);
          return;
        }

        queueRef.current.push(item);
        if (queueRef.current.length > MAX_EVENT_QUEUE) {
          unlockAnimationsAndFlush(message.match);
        }
      }
    },
    [applyRoomIfNewer, playQueuedItem, setPendingAction, unlockAnimationsAndFlush]
  );

  // Hydrate saved session matching this room code and connect the socket.
  useEffect(() => {
    let active = true;
    loadRoomSession()
      .then((stored) => {
        if (!active) {
          return;
        }
        if (stored === null || normalizeRoomCode(stored.code) !== normalizedCode) {
          setTerminalError('No active session found for this room.');
          setHydrated(true);
          return;
        }

        const resolved =
          serverUrlRef.current !== undefined
            ? resolveRoomServerUrl({ envUrl: serverUrlRef.current, isDev: false })
            : resolveRoomServerUrl();
        if (!resolved.ok) {
          setTerminalError(resolved.message);
          setHydrated(true);
          return;
        }

        sessionRef.current = stored;
        setSession(stored);
        setHydrated(true);

        const client = new RoomSocketClient({
          url: toRoomWebSocketUrl(resolved.url, stored.code),
          sessionToken: stored.sessionToken,
          socketFactory: socketFactoryRef.current,
          onStatusChange: (status) => {
            if (active) {
              setConnectionStatus(status);
            }
          },
          onMessage: (message) => {
            if (active) {
              handleServerMessage(message);
            }
          },
          onTerminal: (event) => {
            if (!active) {
              return;
            }
            unlockAnimationsAndFlush();
            setPendingAction(null);
            setTerminalError(terminalMessage(event));
            void clearRoomSession().catch(() => {});
          },
        });
        clientRef.current = client;
        client.connect();
      })
      .catch(() => {
        if (active) {
          setTerminalError('Could not load saved room session.');
          setHydrated(true);
        }
      });

    return () => {
      active = false;
      clearWatchdogs();
      clientRef.current?.disconnect();
      clientRef.current = null;
    };
  }, [clearWatchdogs, handleServerMessage, normalizedCode, setPendingAction, unlockAnimationsAndFlush]);

  // Pause timers when leaving foreground and resync on returning to active.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
      const wasActive = appActiveRef.current;
      const nowActive = nextState === 'active';
      appActiveRef.current = nowActive;

      if (!nowActive) {
        clearWatchdogs();
        clientRef.current?.pauseTimers();
        return;
      }

      if (!wasActive) {
        unlockAnimationsAndFlush();
        setPendingAction(null);
        const client = clientRef.current;
        if (!client) {
          return;
        }
        if (client.getConnectionStatus() === 'connected') {
          client.resumeHeartbeat();
          client.send({ type: 'request_sync' });
        } else if (client.getConnectionStatus() !== 'closed') {
          client.reconnectNow();
        }
      }
    });

    return () => {
      subscription.remove();
    };
  }, [clearWatchdogs, setPendingAction, unlockAnimationsAndFlush]);

  const toggleReady = useCallback(() => {
    const currentRoom = roomRef.current;
    const currentSession = sessionRef.current;
    if (!currentRoom || !currentSession || currentRoom.status !== 'lobby') {
      return;
    }
    const seat = currentRoom.seats.find((entry) => entry.playerId === currentSession.playerId);
    if (!seat || seat.isHost) {
      return;
    }
    clientRef.current?.send({ type: 'set_ready', ready: !seat.ready });
  }, []);

  const startMatch = useCallback(() => {
    clientRef.current?.send({ type: 'start_match' });
  }, []);

  const localSeat =
    room && session
      ? (room.seats.find((seat) => seat.playerId === session.playerId) ?? null)
      : null;
  const activePlayer = match ? (match.players[match.currentPlayerIndex] ?? match.players[0]) : null;
  const isMyTurn = Boolean(
    match &&
      session &&
      match.phase !== 'finished' &&
      activePlayer &&
      activePlayer.id === session.playerId
  );

  const roll = useCallback(() => {
    if (
      !isFocused ||
      !isMyTurn ||
      match?.phase !== 'awaiting_roll' ||
      connectionStatus !== 'connected' ||
      pendingActionRef.current !== null ||
      dieRollingRef.current ||
      boardAnimatingRef.current
    ) {
      return;
    }
    actionCounterRef.current += 1;
    const actionId = nextClientActionId(actionCounterRef.current);
    setActionError(null);
    setPendingAction(actionId);
    const sent = clientRef.current?.send({ type: 'roll_dice', clientActionId: actionId }) ?? false;
    if (!sent) {
      setPendingAction(null);
    }
  }, [connectionStatus, isFocused, isMyTurn, match?.phase, setPendingAction]);

  const selectPawn = useCallback(
    (pawnId: string) => {
      if (
        !isFocused ||
        !isMyTurn ||
        match?.phase !== 'awaiting_move' ||
        connectionStatus !== 'connected' ||
        pendingActionRef.current !== null ||
        dieRollingRef.current ||
        boardAnimatingRef.current
      ) {
        return;
      }
      actionCounterRef.current += 1;
      const actionId = nextClientActionId(actionCounterRef.current);
      setActionError(null);
      setPendingAction(actionId);
      const sent =
        clientRef.current?.send({ type: 'apply_move', pawnId, clientActionId: actionId }) ?? false;
      if (!sent) {
        setPendingAction(null);
      }
    },
    [connectionStatus, isFocused, isMyTurn, match?.phase, setPendingAction]
  );

  const leaveRoom = useCallback(async () => {
    const client = clientRef.current;
    if (roomRef.current?.status === 'lobby') {
      client?.send({ type: 'leave_room' });
    }
    client?.disconnect();
    clientRef.current = null;
    unlockAnimationsAndFlush();
    setPendingAction(null);
    await clearRoomSession().catch(() => {});
  }, [setPendingAction, unlockAnimationsAndFlush]);

  const locked =
    connectionStatus !== 'connected' ||
    terminalError !== null ||
    pendingActionId !== null ||
    isDieRolling ||
    isBoardAnimating;

  return {
    hydrated,
    session,
    room,
    match,
    lastEvents,
    connectionStatus,
    isDieRolling,
    isBoardAnimating,
    rollNonce,
    activePlayer,
    localSeat,
    isMyTurn,
    dieDisabled: locked || !isMyTurn || match?.phase !== 'awaiting_roll',
    boardDisabled: locked || !isMyTurn || match?.phase !== 'awaiting_move',
    actionError,
    terminalError,
    toggleReady,
    startMatch,
    roll,
    selectPawn,
    leaveRoom,
    handleDieAnimationEnd,
    handleBoardAnimationStateChange,
  };
}
