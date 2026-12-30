import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import type { GameEvent, MatchState, PlayerState, TruthOrDarePlayerOutcome } from '@/engine';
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

import { useForcedMoveAutoPlay } from './match-timers';
import { resolveRoomServerUrl, toRoomWebSocketUrl } from './room-api';
import {
  MAX_EVENT_QUEUE,
  dispatchServerMessage,
  formatTerminalRoomMessage,
  nextClientActionId,
  useRoomEventQueue,
} from './room-event-queue';
import {
  RoomSocketClient,
  type RoomConnectionStatus,
  type SocketFactory,
} from './room-socket';
import { useSettings } from './settings-context';

export { MAX_EVENT_QUEUE };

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
  readonly isPromptActor: boolean;
  readonly promptPending: boolean;
  readonly dieDisabled: boolean;
  readonly boardDisabled: boolean;
  readonly actionError: string | null;
  readonly terminalError: string | null;
  readonly toggleReady: () => void;
  readonly startMatch: () => void;
  readonly roll: () => void;
  readonly selectPawn: (pawnId: string) => void;
  readonly resolveChallenge: (outcome: TruthOrDarePlayerOutcome) => void;
  readonly leaveRoom: () => Promise<void>;
  readonly handleDieAnimationEnd: () => void;
  readonly handleBoardAnimationStateChange: (animating: boolean) => void;
}

export function useOnlineRoomController({
  code,
  isFocused,
  serverUrl,
  socketFactory,
}: UseOnlineRoomControllerOptions): OnlineRoomController {
  const { settings } = useSettings();
  const reducedMotion = useReducedMotion();
  const playEvents = useMatchFeedback(
    settings.soundEnabled,
    settings.hapticsEnabled,
    reducedMotion
  );
  const normalizedCode = normalizeRoomCode(code);

  const [hydrated, setHydrated] = useState(false);
  const [session, setSession] = useState<StoredRoomSession | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [match, setMatch] = useState<MatchState | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<RoomConnectionStatus>('idle');
  const [actionError, setActionError] = useState<string | null>(null);
  const [terminalError, setTerminalError] = useState<string | null>(null);
  const [pendingActionId, setPendingActionId] = useState<string | null>(null);
  const [isAppActive, setIsAppActive] = useState(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );

  const clientRef = useRef<RoomSocketClient | null>(null);
  const sessionRef = useRef<StoredRoomSession | null>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  const lastSeqRef = useRef<number>(-1);
  const latestRoomSeqRef = useRef<number>(-1);
  const pendingActionRef = useRef<string | null>(null);
  const actionCounterRef = useRef(0);
  const appActiveRef = useRef(
    AppState.currentState !== 'background' && AppState.currentState !== 'inactive'
  );
  const serverUrlRef = useRef(serverUrl);
  const socketFactoryRef = useRef(socketFactory);

  const eventQueue = useRoomEventQueue(playEvents, setMatch);
  const { clearWatchdogs, enqueueOrPlay, flushAndUnlock, isAnimating } = eventQueue;

  useEffect(() => {
    serverUrlRef.current = serverUrl;
    socketFactoryRef.current = socketFactory;
  }, [serverUrl, socketFactory]);

  const setPendingAction = useCallback((id: string | null) => {
    pendingActionRef.current = id;
    setPendingActionId(id);
  }, []);

  const unlockAnimationsAndFlush = useCallback(
    (nextMatch?: MatchState | null) => {
      flushAndUnlock();
      if (nextMatch !== undefined) {
        setMatch(nextMatch);
      }
    },
    [flushAndUnlock]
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
      dispatchServerMessage(
        {
          lastSeqRef,
          roomRef,
          pendingActionRef,
          requestSync: () => clientRef.current?.send({ type: 'request_sync' }),
          applyRoomIfNewer,
          setRoomDirect: (nextRoom) => {
            latestRoomSeqRef.current = nextRoom.seq;
            roomRef.current = nextRoom;
            setRoom(nextRoom);
          },
          setMatch,
          setActionError,
          setPendingAction,
          unlockAnimationsAndFlush,
          enqueueOrPlay,
        },
        message
      );
    },
    [applyRoomIfNewer, enqueueOrPlay, setPendingAction, unlockAnimationsAndFlush]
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
            setTerminalError(formatTerminalRoomMessage(event));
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
      setIsAppActive(nowActive);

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
  const isPromptActor = Boolean(
    match?.phase === 'awaiting_prompt' &&
      match.pendingPrompt &&
      session &&
      match.pendingPrompt.actorPlayerId === session.playerId
  );

  const roll = useCallback(() => {
    if (
      !isFocused ||
      !isMyTurn ||
      match?.phase !== 'awaiting_roll' ||
      connectionStatus !== 'connected' ||
      pendingActionRef.current !== null ||
      isAnimating()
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
  }, [connectionStatus, isAnimating, isFocused, isMyTurn, match?.phase, setPendingAction]);

  const selectPawn = useCallback(
    (pawnId: string) => {
      if (
        !isFocused ||
        !isMyTurn ||
        match?.phase !== 'awaiting_move' ||
        connectionStatus !== 'connected' ||
        pendingActionRef.current !== null ||
        isAnimating()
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
    [connectionStatus, isAnimating, isFocused, isMyTurn, match?.phase, setPendingAction]
  );

  const resolveChallenge = useCallback(
    (outcome: TruthOrDarePlayerOutcome) => {
      if (
        !isFocused ||
        !isPromptActor ||
        match?.phase !== 'awaiting_prompt' ||
        !match.pendingPrompt ||
        connectionStatus !== 'connected' ||
        pendingActionRef.current !== null ||
        isAnimating()
      ) {
        return;
      }
      actionCounterRef.current += 1;
      const actionId = nextClientActionId(actionCounterRef.current);
      setActionError(null);
      setPendingAction(actionId);
      const sent =
        clientRef.current?.send({
          type: 'resolve_prompt',
          promptId: match.pendingPrompt.id,
          outcome,
          clientActionId: actionId,
        }) ?? false;
      if (!sent) {
        setPendingAction(null);
      }
    },
    [connectionStatus, isAnimating, isFocused, isPromptActor, match, setPendingAction]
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

  const cancelForcedMove = useForcedMoveAutoPlay({
    enabled:
      isFocused &&
      isAppActive &&
      isMyTurn &&
      connectionStatus === 'connected' &&
      pendingActionId === null &&
      terminalError === null &&
      !eventQueue.isDieRolling &&
      !eventQueue.isBoardAnimating,
    match,
    reducedMotion,
    onAutoMove: selectPawn,
  });

  const selectPawnWithCancel = useCallback(
    (pawnId: string) => {
      cancelForcedMove();
      selectPawn(pawnId);
    },
    [cancelForcedMove, selectPawn]
  );

  const locked =
    connectionStatus !== 'connected' ||
    terminalError !== null ||
    pendingActionId !== null ||
    eventQueue.isDieRolling ||
    eventQueue.isBoardAnimating;

  return {
    hydrated,
    session,
    room,
    match,
    lastEvents: eventQueue.lastEvents,
    connectionStatus,
    isDieRolling: eventQueue.isDieRolling,
    isBoardAnimating: eventQueue.isBoardAnimating,
    rollNonce: eventQueue.rollNonce,
    activePlayer,
    localSeat,
    isMyTurn,
    isPromptActor,
    promptPending: pendingActionId !== null,
    dieDisabled: locked || !isMyTurn || match?.phase !== 'awaiting_roll',
    boardDisabled: locked || !isMyTurn || match?.phase !== 'awaiting_move',
    actionError,
    terminalError,
    toggleReady,
    startMatch,
    roll,
    selectPawn: selectPawnWithCancel,
    resolveChallenge,
    leaveRoom,
    handleDieAnimationEnd: eventQueue.handleDieAnimationEnd,
    handleBoardAnimationStateChange: eventQueue.handleBoardAnimationStateChange,
  };
}
