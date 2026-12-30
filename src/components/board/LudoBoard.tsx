import { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

import {
  type GameEvent,
  type MatchState,
  FINISH_PROGRESS,
  YARD_PROGRESS,
  getLegalMoves,
} from '@/engine';
import { colors, radii, shadows } from '@/theme/tokens';

import { BoardGrid } from './BoardGrid';
import {
  BOARD_GRID_SIZE,
  FINISH_ZONE_COORDS,
  OUTER_TILE_COORDS,
  computeBoardPawnLayouts,
  getCaptureRewindWaypoints,
  getMoveWaypoints,
} from './board-layout';
import { ActiveYardGlow, LandingPreviewLayer, YardRankCrests } from './BoardOverlays';
import { type BurstKind, CaptureBurst } from './CaptureBurst';
import {
  type PawnMoveAnimation,
  DEPLOY_DURATION_MS,
  PawnToken,
  REDUCED_MOVE_DURATION_MS,
  STEP_DURATION_MS,
} from './PawnToken';

export interface LudoBoardProps {
  readonly state: MatchState;
  readonly boardSize: number;
  readonly lastEvents?: readonly GameEvent[];
  readonly onSelectPawn: (pawnId: string) => void;
  readonly onAnimationStateChange?: (animating: boolean) => void;
  readonly disabled?: boolean;
}

interface BurstSpec {
  readonly key: number;
  readonly x: number;
  readonly y: number;
  readonly delayMs: number;
  readonly kind: BurstKind;
}

const SHAKE_EASE = Easing.bezier(0.23, 1, 0.32, 1);

function hashSequenceKey(seed: number, turnCount: number, moveKey: string): number {
  let hash = (seed ^ (turnCount * 2654435761)) >>> 0;
  for (let i = 0; i < moveKey.length; i++) {
    hash = Math.imul(hash ^ moveKey.charCodeAt(i), 16777619) >>> 0;
  }
  return hash;
}

export function LudoBoard({
  state,
  boardSize,
  lastEvents = [],
  onSelectPawn,
  onAnimationStateChange,
  disabled = false,
}: LudoBoardProps) {
  const reducedMotion = useReducedMotion();
  const activeSequenceRef = useRef<string | null>(null);
  const completedSequenceRef = useRef<string | null>(null);
  const onAnimationStateChangeRef = useRef(onAnimationStateChange);
  const shakeX = useSharedValue(0);

  useEffect(() => {
    onAnimationStateChangeRef.current = onAnimationStateChange;
  }, [onAnimationStateChange]);

  const legalMoves = useMemo(
    () => (state.phase === 'awaiting_move' ? getLegalMoves(state) : []),
    [state]
  );

  const legalPawnIds = useMemo(
    () => new Set(legalMoves.map((move) => move.pawnId)),
    [legalMoves]
  );

  const activePlayer = state.players[state.currentPlayerIndex] ?? state.players[0];

  const layouts = useMemo(
    () => computeBoardPawnLayouts(state, legalPawnIds),
    [state, legalPawnIds]
  );

  const layoutByPawnId = useMemo(
    () => new Map(layouts.map((layout) => [layout.pawnId, layout])),
    [layouts]
  );

  const handleSequenceComplete = useCallback((seqId: string) => {
    if (completedSequenceRef.current === seqId) {
      return;
    }
    completedSequenceRef.current = seqId;
    if (activeSequenceRef.current === seqId) {
      activeSequenceRef.current = null;
    }
    onAnimationStateChangeRef.current?.(false);
  }, []);

  const sequencePlan = useMemo(() => {
    const moveEvent = lastEvents.find((event) => event.type === 'pawn_moved');
    if (!moveEvent) {
      return null;
    }
    const movedLayout = layoutByPawnId.get(moveEvent.pawnId);
    if (!movedLayout) {
      return null;
    }

    const captures = lastEvents.filter((event) => event.type === 'pawn_captured');
    const isDeploy = moveEvent.fromProgress === YARD_PROGRESS;
    const isFinish = moveEvent.toProgress === FINISH_PROGRESS;
    const waypoints = getMoveWaypoints(
      movedLayout.color,
      movedLayout.slotIndex,
      moveEvent.fromProgress,
      moveEvent.toProgress
    );
    const attackerDurationMs = reducedMotion
      ? REDUCED_MOVE_DURATION_MS
      : isDeploy
        ? DEPLOY_DURATION_MS
        : Math.max(1, waypoints.length) * STEP_DURATION_MS;

    const seqId = `${state.seed}:${state.turnCount}:${moveEvent.pawnId}:${moveEvent.fromProgress}->${moveEvent.toProgress}:${captures.map((c) => c.capturedPawnId).join(',')}`;
    const lastCapturePawnId =
      captures.length > 0 ? captures[captures.length - 1].capturedPawnId : null;

    const animations = new Map<string, PawnMoveAnimation>();
    animations.set(moveEvent.pawnId, {
      key: `${seqId}:move`,
      waypoints,
      kind: isDeploy ? 'deploy' : 'hop',
      delayMs: 0,
      seqId: lastCapturePawnId === null ? seqId : undefined,
    });

    for (const capture of captures) {
      const capturedLayout = layoutByPawnId.get(capture.capturedPawnId);
      if (!capturedLayout) {
        continue;
      }
      animations.set(capture.capturedPawnId, {
        key: `${seqId}:cap:${capture.capturedPawnId}`,
        waypoints: getCaptureRewindWaypoints(
          capturedLayout.color,
          capturedLayout.slotIndex,
          capture.tile
        ),
        kind: 'captured_return',
        delayMs: attackerDurationMs,
        seqId: capture.capturedPawnId === lastCapturePawnId ? seqId : undefined,
      });
    }

    let burst: BurstSpec | null = null;
    if (captures.length > 0) {
      const tileCoord = OUTER_TILE_COORDS[captures[0].tile];
      if (tileCoord) {
        burst = {
          key: hashSequenceKey(state.seed, state.turnCount, seqId),
          x: tileCoord.x,
          y: tileCoord.y,
          delayMs: attackerDurationMs,
          kind: 'capture',
        };
      }
    } else if (isFinish) {
      const finishCoord = FINISH_ZONE_COORDS[movedLayout.color];
      burst = {
        key: hashSequenceKey(state.seed, state.turnCount, `${seqId}:home`),
        x: finishCoord.x,
        y: finishCoord.y,
        delayMs: attackerDurationMs,
        kind: 'home',
      };
    }

    return { seqId, animations, burst, hasCapture: captures.length > 0, attackerDurationMs };
  }, [lastEvents, layoutByPawnId, reducedMotion, state.seed, state.turnCount]);

  useEffect(() => {
    if (!sequencePlan) {
      completedSequenceRef.current = null;
      cancelAnimation(shakeX);
      shakeX.set(0);
      if (activeSequenceRef.current !== null) {
        activeSequenceRef.current = null;
        onAnimationStateChangeRef.current?.(false);
      }
      return;
    }
    if (completedSequenceRef.current === sequencePlan.seqId) {
      return;
    }
    if (activeSequenceRef.current !== sequencePlan.seqId) {
      activeSequenceRef.current = sequencePlan.seqId;
      onAnimationStateChangeRef.current?.(true);

      if (sequencePlan.hasCapture && !reducedMotion) {
        cancelAnimation(shakeX);
        shakeX.set(
          withDelay(
            sequencePlan.attackerDurationMs,
            withSequence(
              withTiming(-5, { duration: 35, easing: SHAKE_EASE }),
              withTiming(5, { duration: 45, easing: SHAKE_EASE }),
              withTiming(-3, { duration: 40, easing: SHAKE_EASE }),
              withTiming(3, { duration: 40, easing: SHAKE_EASE }),
              withTiming(0, { duration: 40, easing: SHAKE_EASE })
            )
          )
        );
      }
    }
  }, [sequencePlan, reducedMotion, shakeX]);

  useEffect(() => () => cancelAnimation(shakeX), [shakeX]);

  const frameShakeStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: shakeX.get() }],
  }));

  const cellSize = boardSize / BOARD_GRID_SIZE;
  const pawnSize = Math.max(20, Math.round(cellSize * 0.92));

  return (
    <Animated.View
      style={[styles.frame, shadows.board, frameShakeStyle]}
      testID="ludo-board-frame"
    >
      <View
        style={[
          styles.surface,
          {
            width: boardSize,
            height: boardSize,
          },
        ]}
      >
        <BoardGrid size={boardSize} />
        <ActiveYardGlow
          color={activePlayer.color}
          boardSize={boardSize}
          active={state.phase !== 'finished'}
        />
        <YardRankCrests
          players={state.players}
          rankings={state.rankings}
          boardSize={boardSize}
        />
        <LandingPreviewLayer
          state={state}
          legalMoves={legalMoves}
          boardSize={boardSize}
          visible={!disabled && state.phase === 'awaiting_move'}
        />
        <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
          {layouts.map((layout) => (
            <PawnToken
              key={layout.pawnId}
              pawnId={layout.pawnId}
              color={layout.color}
              centerX={layout.x * boardSize}
              centerY={layout.y * boardSize}
              boardSize={boardSize}
              size={pawnSize}
              stackScale={layout.scale}
              zIndex={layout.zIndex}
              isSelectable={layout.isSelectable}
              disabled={disabled}
              moveAnimation={sequencePlan?.animations.get(layout.pawnId) ?? null}
              onMoveComplete={handleSequenceComplete}
              onPress={onSelectPawn}
            />
          ))}
          {sequencePlan?.burst ? (
            <CaptureBurst
              burstKey={sequencePlan.burst.key}
              centerX={sequencePlan.burst.x * boardSize}
              centerY={sequencePlan.burst.y * boardSize}
              size={cellSize * 1.15}
              delayMs={sequencePlan.burst.delayMs}
              kind={sequencePlan.burst.kind}
            />
          ) : null}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  frame: {
    padding: 6,
    borderRadius: radii.md + 3,
    backgroundColor: colors.boardFrame,
    borderWidth: 2,
    borderColor: colors.boardFrameDark,
    borderTopColor: colors.boardFrameLight,
    borderBottomWidth: 5,
    alignSelf: 'center',
  },
  surface: {
    position: 'relative',
    borderRadius: radii.sm,
    overflow: 'visible',
  },
});
