import { useCallback, useEffect, useRef, useState } from 'react';

import type { GameEvent, MatchState } from '@/engine';
import type { RoomSnapshot, ServerMessage } from '@/protocol';

import { BOARD_WATCHDOG_MS, DIE_WATCHDOG_MS } from './match-controller';
import type { RoomSocketTerminalEvent } from './room-socket';

export const MAX_EVENT_QUEUE = 4;

export function formatTerminalRoomMessage(event: RoomSocketTerminalEvent): string {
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

export function nextClientActionId(counter: number): string {
  return `act-${Date.now().toString(36)}-${counter}`;
}

export interface DispatchServerMessageDeps {
  readonly lastSeqRef: { current: number };
  readonly roomRef: { current: RoomSnapshot | null };
  readonly pendingActionRef: { current: string | null };
  readonly requestSync: () => void;
  readonly applyRoomIfNewer: (room: RoomSnapshot) => void;
  readonly setRoomDirect: (room: RoomSnapshot) => void;
  readonly setMatch: (match: MatchState | null) => void;
  readonly setActionError: (message: string | null) => void;
  readonly setPendingAction: (id: string | null) => void;
  readonly unlockAnimationsAndFlush: (nextMatch?: MatchState | null) => void;
  readonly enqueueOrPlay: (item: QueuedGameEvents, applyMatch: (match: MatchState) => void) => void;
}

export function dispatchServerMessage(
  deps: DispatchServerMessageDeps,
  message: ServerMessage
): void {
  if (message.type === 'error') {
    if (
      message.clientActionId !== undefined &&
      message.clientActionId === deps.pendingActionRef.current
    ) {
      deps.setPendingAction(null);
    }
    deps.setActionError(message.message);
    return;
  }

  if (message.type === 'room_closed') {
    return;
  }

  if (message.type === 'room_snapshot') {
    deps.lastSeqRef.current = message.seq;
    deps.setRoomDirect(message.room);
    deps.setActionError(null);
    deps.setPendingAction(null);
    deps.unlockAnimationsAndFlush(message.match);
    return;
  }

  if (deps.lastSeqRef.current >= 0 && message.seq <= deps.lastSeqRef.current) {
    return;
  }

  if (deps.lastSeqRef.current >= 0 && message.seq > deps.lastSeqRef.current + 1) {
    deps.requestSync();
    return;
  }

  deps.lastSeqRef.current = message.seq;

  if (message.type === 'room_updated') {
    deps.applyRoomIfNewer(message.room);
    return;
  }

  if (message.type === 'player_presence') {
    const current = deps.roomRef.current;
    if (current) {
      deps.applyRoomIfNewer({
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
      });
    }
    return;
  }

  if (message.type === 'match_started') {
    deps.applyRoomIfNewer(message.room);
    deps.setActionError(null);
    deps.setPendingAction(null);
    deps.unlockAnimationsAndFlush(message.match);
    return;
  }

  if (message.type === 'game_events') {
    if (
      message.clientActionId !== undefined &&
      message.clientActionId === deps.pendingActionRef.current
    ) {
      deps.setPendingAction(null);
    }
    deps.setActionError(null);
    deps.applyRoomIfNewer(message.room);
    deps.enqueueOrPlay(
      {
        seq: message.seq,
        events: message.events,
        match: message.match,
        room: message.room,
      },
      deps.setMatch
    );
  }
}

export interface QueuedGameEvents {
  readonly seq: number;
  readonly events: readonly GameEvent[];
  readonly match: MatchState;
  readonly room: RoomSnapshot;
}

export interface RoomEventQueueState {
  readonly lastEvents: readonly GameEvent[];
  readonly isDieRolling: boolean;
  readonly isBoardAnimating: boolean;
  readonly rollNonce: number;
  readonly isAnimating: () => boolean;
  readonly clearWatchdogs: () => void;
  readonly flushAndUnlock: () => MatchState | null;
  readonly enqueueOrPlay: (item: QueuedGameEvents, onApplyMatch: (match: MatchState) => void) => void;
  readonly resetEvents: () => void;
  readonly handleDieAnimationEnd: () => void;
  readonly handleBoardAnimationStateChange: (animating: boolean) => void;
}

export function useRoomEventQueue(
  onPlayEvents: (events: readonly GameEvent[]) => void,
  onApplyMatch: (match: MatchState) => void
): RoomEventQueueState {
  const [lastEvents, setLastEvents] = useState<readonly GameEvent[]>([]);
  const [isDieRolling, setIsDieRolling] = useState(false);
  const [isBoardAnimating, setIsBoardAnimating] = useState(false);
  const [rollNonce, setRollNonce] = useState(0);

  const queueRef = useRef<QueuedGameEvents[]>([]);
  const dieRollingRef = useRef(false);
  const boardAnimatingRef = useRef(false);
  const dieWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const boardWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onPlayEventsRef = useRef(onPlayEvents);
  const onApplyMatchRef = useRef(onApplyMatch);
  const advanceQueueRef = useRef<() => void>(() => {});

  useEffect(() => {
    onPlayEventsRef.current = onPlayEvents;
  }, [onPlayEvents]);

  useEffect(() => {
    onApplyMatchRef.current = onApplyMatch;
  }, [onApplyMatch]);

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

  const playQueuedItem = useCallback((item: QueuedGameEvents) => {
    const hasRoll = item.events.some((event) => event.type === 'dice_rolled');
    const hasMove = item.events.some((event) => event.type === 'pawn_moved');

    onApplyMatchRef.current(item.match);
    setLastEvents(item.events);
    onPlayEventsRef.current(item.events);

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
  }, []);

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

  const flushAndUnlock = useCallback(() => {
    clearWatchdogs();
    const lastQueued = queueRef.current[queueRef.current.length - 1]?.match ?? null;
    queueRef.current = [];
    dieRollingRef.current = false;
    boardAnimatingRef.current = false;
    setIsDieRolling(false);
    setIsBoardAnimating(false);
    setLastEvents([]);
    return lastQueued;
  }, [clearWatchdogs]);

  const enqueueOrPlay = useCallback(
    (item: QueuedGameEvents, applyMatch: (match: MatchState) => void) => {
      onApplyMatchRef.current = applyMatch;
      if (!dieRollingRef.current && !boardAnimatingRef.current && queueRef.current.length === 0) {
        playQueuedItem(item);
        return;
      }
      queueRef.current.push(item);
      if (queueRef.current.length > MAX_EVENT_QUEUE) {
        flushAndUnlock();
        applyMatch(item.match);
      }
    },
    [flushAndUnlock, playQueuedItem]
  );

  const resetEvents = useCallback(() => {
    setLastEvents([]);
  }, []);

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

  const isAnimating = useCallback(
    () => dieRollingRef.current || boardAnimatingRef.current,
    []
  );

  return {
    lastEvents,
    isDieRolling,
    isBoardAnimating,
    rollNonce,
    isAnimating,
    clearWatchdogs,
    flushAndUnlock,
    enqueueOrPlay,
    resetEvents,
    handleDieAnimationEnd,
    handleBoardAnimationStateChange,
  };
}
