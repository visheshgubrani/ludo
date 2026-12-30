import {
  Easing,
  type SharedValue,
  cancelAnimation,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import type { BoardPoint } from './board-layout';

export const STEP_DURATION_MS = 100;
export const DEPLOY_DURATION_MS = 200;
export const HIT_STOP_MS = 65;
export const RETURN_DURATION_MS = 260;
export const REDUCED_MOVE_DURATION_MS = 90;

export function getCaptureRewindDurationMs(waypointCount: number): number {
  return Math.max(260, Math.min(480, 220 + waypointCount * 6));
}

export type PawnMoveKind = 'hop' | 'deploy' | 'captured_return';

export interface PawnMoveAnimation {
  readonly key: string;
  readonly waypoints: readonly BoardPoint[];
  readonly kind: PawnMoveKind;
  readonly delayMs: number;
  readonly seqId?: string;
}

export const EASE_OUT = Easing.bezier(0.23, 1, 0.32, 1);
export const EASE_IN_OUT = Easing.bezier(0.77, 0, 0.175, 1);

export interface PawnAnimValues {
  readonly tx: SharedValue<number>;
  readonly ty: SharedValue<number>;
  readonly liftY: SharedValue<number>;
  readonly scale: SharedValue<number>;
  readonly hopScaleX: SharedValue<number>;
  readonly hopScaleY: SharedValue<number>;
}

export function runPawnMoveAnimation(params: {
  readonly values: PawnAnimValues;
  readonly moveAnimation: PawnMoveAnimation;
  readonly targetX: number;
  readonly targetY: number;
  readonly boardSize: number;
  readonly size: number;
  readonly stackScale: number;
  readonly reducedMotion: boolean;
  readonly onMoveComplete?: (seqId: string) => void;
}): void {
  const {
    values: { tx, ty, liftY, scale, hopScaleX, hopScaleY },
    moveAnimation,
    targetX,
    targetY,
    boardSize,
    size,
    stackScale,
    reducedMotion,
    onMoveComplete,
  } = params;

  cancelAnimation(tx);
  cancelAnimation(ty);
  cancelAnimation(liftY);
  cancelAnimation(hopScaleX);
  cancelAnimation(hopScaleY);

  const finalSeqId = moveAnimation.seqId;
  const notifyComplete = (finished?: boolean) => {
    'worklet';
    if (finished && finalSeqId && onMoveComplete) {
      scheduleOnRN(onMoveComplete, finalSeqId);
    }
  };

  if (reducedMotion) {
    liftY.set(0);
    hopScaleX.set(1);
    hopScaleY.set(1);
    tx.set(
      withDelay(
        moveAnimation.delayMs,
        withTiming(targetX, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT })
      )
    );
    ty.set(
      withDelay(
        moveAnimation.delayMs,
        withTiming(
          targetY,
          { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT },
          notifyComplete
        )
      )
    );
    scale.set(withTiming(stackScale, { duration: REDUCED_MOVE_DURATION_MS, easing: EASE_OUT }));
    return;
  }

  if (moveAnimation.kind === 'captured_return') {
    const waypoints = moveAnimation.waypoints;
    const totalMs = getCaptureRewindDurationMs(waypoints.length);
    const startDelay = moveAnimation.delayMs + HIT_STOP_MS;
    const stepMs = Math.max(18, Math.round(totalMs / Math.max(1, waypoints.length)));
    const xSteps = waypoints.map((wp, idx) =>
      withTiming(idx === waypoints.length - 1 ? targetX : wp.x * boardSize - size / 2, {
        duration: stepMs,
        easing: EASE_IN_OUT,
      })
    );
    const ySteps = waypoints.map((wp, idx) =>
      withTiming(
        idx === waypoints.length - 1 ? targetY : wp.y * boardSize - size / 2,
        { duration: stepMs, easing: EASE_IN_OUT },
        idx === waypoints.length - 1 ? notifyComplete : undefined
      )
    );
    tx.set(withDelay(startDelay, withSequence(...xSteps)));
    ty.set(withDelay(startDelay, withSequence(...ySteps)));
    liftY.set(
      withDelay(
        startDelay,
        withSequence(
          withTiming(-Math.round(size * 0.45), { duration: totalMs * 0.35, easing: EASE_OUT }),
          withTiming(0, { duration: totalMs * 0.65, easing: EASE_OUT })
        )
      )
    );
    hopScaleX.set(
      withDelay(
        startDelay,
        withSequence(
          withTiming(0.84, { duration: totalMs * 0.5, easing: EASE_OUT }),
          withSpring(1, { duration: totalMs * 0.5, dampingRatio: 0.72 })
        )
      )
    );
    hopScaleY.set(
      withDelay(
        startDelay,
        withSequence(
          withTiming(0.84, { duration: totalMs * 0.5, easing: EASE_OUT }),
          withSpring(1, { duration: totalMs * 0.5, dampingRatio: 0.72 })
        )
      )
    );
    scale.set(
      withDelay(
        startDelay,
        withSpring(stackScale, { duration: totalMs, dampingRatio: 0.85 })
      )
    );
    return;
  }

  if (moveAnimation.kind === 'deploy') {
    const liftHeight = Math.round(size * 0.62);
    tx.set(withSpring(targetX, { duration: DEPLOY_DURATION_MS, dampingRatio: 0.78 }));
    ty.set(
      withSpring(targetY, { duration: DEPLOY_DURATION_MS, dampingRatio: 0.78 }, notifyComplete)
    );
    liftY.set(
      withSequence(
        withTiming(-liftHeight, { duration: DEPLOY_DURATION_MS * 0.45, easing: EASE_OUT }),
        withSpring(0, { duration: DEPLOY_DURATION_MS * 0.55, dampingRatio: 0.66 })
      )
    );
    hopScaleX.set(
      withSequence(
        withTiming(1.12, { duration: DEPLOY_DURATION_MS * 0.16, easing: EASE_OUT }),
        withTiming(0.92, { duration: DEPLOY_DURATION_MS * 0.34, easing: EASE_OUT }),
        withTiming(1.1, { duration: DEPLOY_DURATION_MS * 0.24, easing: EASE_OUT }),
        withSpring(1, { duration: DEPLOY_DURATION_MS * 0.26, dampingRatio: 0.7 })
      )
    );
    hopScaleY.set(
      withSequence(
        withTiming(0.88, { duration: DEPLOY_DURATION_MS * 0.16, easing: EASE_OUT }),
        withTiming(1.12, { duration: DEPLOY_DURATION_MS * 0.34, easing: EASE_OUT }),
        withTiming(0.92, { duration: DEPLOY_DURATION_MS * 0.24, easing: EASE_OUT }),
        withSpring(1, { duration: DEPLOY_DURATION_MS * 0.26, dampingRatio: 0.7 })
      )
    );
    scale.set(withSpring(stackScale, { duration: DEPLOY_DURATION_MS, dampingRatio: 0.82 }));
    return;
  }

  const stepCount = moveAnimation.waypoints.length;
  const stepLift = Math.round(size * 0.46);
  const xSteps = moveAnimation.waypoints.map((wp, idx) => {
    const destX = idx === stepCount - 1 ? targetX : wp.x * boardSize - size / 2;
    return withTiming(destX, { duration: STEP_DURATION_MS, easing: EASE_IN_OUT });
  });
  const ySteps = moveAnimation.waypoints.map((wp, idx) => {
    const destY = idx === stepCount - 1 ? targetY : wp.y * boardSize - size / 2;
    const isLast = idx === stepCount - 1;
    return withTiming(
      destY,
      { duration: STEP_DURATION_MS, easing: EASE_IN_OUT },
      isLast ? notifyComplete : undefined
    );
  });
  const liftSteps = moveAnimation.waypoints.flatMap(() => [
    withTiming(-stepLift, { duration: STEP_DURATION_MS * 0.46, easing: EASE_OUT }),
    withTiming(0, { duration: STEP_DURATION_MS * 0.54, easing: EASE_OUT }),
  ]);
  const scaleXSteps = moveAnimation.waypoints.flatMap(() => [
    withTiming(0.92, { duration: STEP_DURATION_MS * 0.44, easing: EASE_OUT }),
    withTiming(1.1, { duration: STEP_DURATION_MS * 0.32, easing: EASE_OUT }),
    withTiming(1, { duration: STEP_DURATION_MS * 0.24, easing: EASE_OUT }),
  ]);
  const scaleYSteps = moveAnimation.waypoints.flatMap(() => [
    withTiming(1.12, { duration: STEP_DURATION_MS * 0.44, easing: EASE_OUT }),
    withTiming(0.9, { duration: STEP_DURATION_MS * 0.32, easing: EASE_OUT }),
    withTiming(1, { duration: STEP_DURATION_MS * 0.24, easing: EASE_OUT }),
  ]);

  tx.set(withSequence(...xSteps));
  ty.set(withSequence(...ySteps));
  liftY.set(withSequence(...liftSteps));
  hopScaleX.set(withSequence(...scaleXSteps));
  hopScaleY.set(withSequence(...scaleYSteps));
  scale.set(
    withDelay(
      Math.max(0, (stepCount - 1) * STEP_DURATION_MS),
      withSpring(stackScale, { duration: 160, dampingRatio: 0.85 })
    )
  );
}
