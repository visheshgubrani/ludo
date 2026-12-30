import { fireEvent, render, screen } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import { type GameEvent, YARD_PROGRESS, createMatch } from '@/engine';

import * as BoardGridModule from './BoardGrid';
import { LudoBoard } from './LudoBoard';
import { DEPLOY_DURATION_MS, REDUCED_MOVE_DURATION_MS, STEP_DURATION_MS } from './PawnToken';

function createTwoPlayerMatch() {
  return createMatch({
    seed: 99,
    players: [
      { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Player 2', color: 'yellow', kind: 'human' },
    ],
  });
}

describe('LudoBoard', () => {
  beforeEach(() => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
  });

  it('renders all player pawns and shows legal-move rings only during awaiting_move', async () => {
    const initial = createTwoPlayerMatch();
    const onSelectPawn = jest.fn();

    const { rerender } = await render(
      <LudoBoard state={initial} boardSize={300} onSelectPawn={onSelectPawn} />
    );

    expect(screen.getAllByTestId(/^pawn-/)).toHaveLength(8);
    expect(screen.queryAllByTestId(/^legal-ring-/)).toHaveLength(0);

    // Put Player 1 (red) in awaiting_move with a 6 so all 4 yard pawns are legal.
    const awaitingMove = {
      ...initial,
      phase: 'awaiting_move' as const,
      lastRoll: 6,
      turnCount: 1,
    };

    await rerender(<LudoBoard state={awaitingMove} boardSize={300} onSelectPawn={onSelectPawn} />);

    expect(screen.getAllByTestId(/^legal-ring-/)).toHaveLength(4);
    const legalPawnId = awaitingMove.pawns[0].id;
    fireEvent.press(screen.getByTestId(`pawn-${legalPawnId}`));
    expect(onSelectPawn).toHaveBeenCalledWith(legalPawnId);
  });

  it('keeps the static BoardGrid memoized when MatchState changes', async () => {
    const memoGrid = BoardGridModule.BoardGrid as unknown as {
      $$typeof?: symbol;
      type?: (...args: unknown[]) => unknown;
    };
    expect(memoGrid.$$typeof).toBe(Symbol.for('react.memo'));

    const initial = createTwoPlayerMatch();
    const onSelectPawn = jest.fn();

    const { rerender, toJSON } = await render(
      <LudoBoard state={initial} boardSize={300} onSelectPawn={onSelectPawn} />
    );
    const getGridTree = () => {
      const root = toJSON() as { children?: { children?: unknown[] }[] };
      return root?.children?.[0]?.children?.[0];
    };
    const firstTree = getGridTree();

    const updated = {
      ...initial,
      phase: 'awaiting_move' as const,
      lastRoll: 6,
      turnCount: 1,
    };
    await rerender(<LudoBoard state={updated} boardSize={300} onSelectPawn={onSelectPawn} />);

    const secondTree = getGridTree();
    expect(secondTree).toEqual(firstTree);
  });

  it('sorts legal active-player pawns above opponent pawns on a shared safe tile and blocks non-legal taps', async () => {
    const initial = createTwoPlayerMatch();
    const pawns = initial.pawns.map((pawn) => {
      if (pawn.color === 'red' && pawn.id.endsWith('-0')) {
        return { ...pawn, progress: 8 };
      }
      if (pawn.color === 'yellow' && pawn.id.endsWith('-0')) {
        return { ...pawn, progress: 34 }; // outer tile 8
      }
      return pawn;
    });

    const state = {
      ...initial,
      pawns,
      phase: 'awaiting_move' as const,
      lastRoll: 3,
      turnCount: 1,
    };
    const redPawn = pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const yellowPawn = pawns.find((p) => p.color === 'yellow' && p.id.endsWith('-0'))!;
    const onSelectPawn = jest.fn();

    await render(<LudoBoard state={state} boardSize={300} onSelectPawn={onSelectPawn} />);

    fireEvent.press(screen.getByTestId(`pawn-${yellowPawn.id}`));
    expect(onSelectPawn).not.toHaveBeenCalled();

    fireEvent.press(screen.getByTestId(`pawn-${redPawn.id}`));
    expect(onSelectPawn).toHaveBeenCalledWith(redPawn.id);
  });

  it('ignores pawn taps when disabled and preserves legal rings under reduced motion', async () => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(true);
    const initial = createTwoPlayerMatch();
    const state = {
      ...initial,
      phase: 'awaiting_move' as const,
      lastRoll: 6,
      turnCount: 1,
    };
    const onSelectPawn = jest.fn();

    await render(
      <LudoBoard state={state} boardSize={300} onSelectPawn={onSelectPawn} disabled />
    );

    expect(screen.getAllByTestId(/^legal-ring-/)).toHaveLength(4);
    fireEvent.press(screen.getByTestId(`pawn-${state.pawns[0].id}`));
    expect(onSelectPawn).not.toHaveBeenCalled();
  });

  it('animates a multi-step track hop across waypoints and notifies completion once', async () => {
    const timingSpy = jest.spyOn(Reanimated, 'withTiming');
    const sequenceSpy = jest.spyOn(Reanimated, 'withSequence');
    const initial = createTwoPlayerMatch();
    const movingPawn = initial.pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const movedState = {
      ...initial,
      turnCount: 2,
      pawns: initial.pawns.map((p) => (p.id === movingPawn.id ? { ...p, progress: 8 } : p)),
    };
    const events: GameEvent[] = [
      {
        type: 'pawn_moved',
        playerId: movingPawn.playerId,
        pawnId: movingPawn.id,
        fromProgress: 2,
        toProgress: 8,
      },
    ];
    const onAnimationStateChange = jest.fn();

    await render(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );

    expect(sequenceSpy).toHaveBeenCalled();
    expect(timingSpy).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ duration: STEP_DURATION_MS }),
      expect.anything()
    );
    expect(onAnimationStateChange).toHaveBeenCalledWith(false);
    expect(onAnimationStateChange).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('capture-burst-ring')).toBeNull();
    timingSpy.mockRestore();
    sequenceSpy.mockRestore();
  });

  it('animates a yard deploy hop with a spring settle', async () => {
    const springSpy = jest.spyOn(Reanimated, 'withSpring');
    const initial = createTwoPlayerMatch();
    const movingPawn = initial.pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const movedState = {
      ...initial,
      turnCount: 1,
      pawns: initial.pawns.map((p) => (p.id === movingPawn.id ? { ...p, progress: 0 } : p)),
    };
    const events: GameEvent[] = [
      {
        type: 'pawn_moved',
        playerId: movingPawn.playerId,
        pawnId: movingPawn.id,
        fromProgress: YARD_PROGRESS,
        toProgress: 0,
      },
    ];
    const onAnimationStateChange = jest.fn();

    await render(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );

    expect(springSpy).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ duration: DEPLOY_DURATION_MS }),
      expect.anything()
    );
    expect(onAnimationStateChange).toHaveBeenCalledWith(false);
    springSpy.mockRestore();
  });

  it('triggers a capture burst and delayed yard returns for multi-pawn captures', async () => {
    const delaySpy = jest.spyOn(Reanimated, 'withDelay');
    const initial = createTwoPlayerMatch();
    const attacker = initial.pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const victims = initial.pawns.filter(
      (p) => p.color === 'yellow' && (p.id.endsWith('-0') || p.id.endsWith('-1'))
    );
    const movedState = {
      ...initial,
      turnCount: 5,
      pawns: initial.pawns.map((p) => {
        if (p.id === attacker.id) return { ...p, progress: 6 };
        if (victims.some((v) => v.id === p.id)) return { ...p, progress: YARD_PROGRESS };
        return p;
      }),
    };
    const events: GameEvent[] = [
      {
        type: 'pawn_moved',
        playerId: attacker.playerId,
        pawnId: attacker.id,
        fromProgress: 2,
        toProgress: 6,
      },
      ...victims.map((v) => ({
        type: 'pawn_captured' as const,
        attackerPlayerId: attacker.playerId,
        attackerPawnId: attacker.id,
        capturedPlayerId: v.playerId,
        capturedPawnId: v.id,
        tile: 6,
      })),
    ];
    const onAnimationStateChange = jest.fn();

    await render(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );

    expect(screen.getByTestId('capture-burst-ring')).toBeOnTheScreen();
    expect(screen.getByTestId('capture-burst-label')).toHaveTextContent('CUT!');
    expect(delaySpy).toHaveBeenCalledWith(4 * STEP_DURATION_MS, expect.anything());
    expect(onAnimationStateChange).toHaveBeenCalledWith(false);
    expect(onAnimationStateChange).toHaveBeenCalledTimes(1);
    delaySpy.mockRestore();
  });

  it('uses brief direct settles without hop arcs under reduced motion', async () => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(true);
    const timingSpy = jest.spyOn(Reanimated, 'withTiming');
    const initial = createTwoPlayerMatch();
    const attacker = initial.pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const victim = initial.pawns.find((p) => p.color === 'yellow' && p.id.endsWith('-0'))!;
    const movedState = {
      ...initial,
      turnCount: 3,
      pawns: initial.pawns.map((p) => (p.id === attacker.id ? { ...p, progress: 5 } : p)),
    };
    const events: GameEvent[] = [
      {
        type: 'pawn_moved',
        playerId: attacker.playerId,
        pawnId: attacker.id,
        fromProgress: 2,
        toProgress: 5,
      },
      {
        type: 'pawn_captured',
        attackerPlayerId: attacker.playerId,
        attackerPawnId: attacker.id,
        capturedPlayerId: victim.playerId,
        capturedPawnId: victim.id,
        tile: 5,
      },
    ];
    const onAnimationStateChange = jest.fn();

    await render(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );

    expect(timingSpy).toHaveBeenCalledWith(
      expect.any(Number),
      expect.objectContaining({ duration: REDUCED_MOVE_DURATION_MS }),
      expect.anything()
    );
    expect(onAnimationStateChange).toHaveBeenCalledWith(false);
    timingSpy.mockRestore();
  });

  it('clears completed sequence tracking after reset so an identical move unlocks cleanly', async () => {
    const initial = createTwoPlayerMatch();
    const movingPawn = initial.pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const movedState = {
      ...initial,
      turnCount: 1,
      pawns: initial.pawns.map((p) => (p.id === movingPawn.id ? { ...p, progress: 0 } : p)),
    };
    const events: GameEvent[] = [
      {
        type: 'pawn_moved',
        playerId: movingPawn.playerId,
        pawnId: movingPawn.id,
        fromProgress: YARD_PROGRESS,
        toProgress: 0,
      },
    ];
    const onAnimationStateChange = jest.fn();

    const { rerender } = await render(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );
    expect(onAnimationStateChange).toHaveBeenCalledTimes(1);
    expect(onAnimationStateChange).toHaveBeenLastCalledWith(false);

    // Simulate Reset clearing lastEvents, then replaying the exact same seed/turn-1 move.
    await rerender(
      <LudoBoard
        state={initial}
        boardSize={300}
        lastEvents={[]}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );
    await rerender(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );

    expect(onAnimationStateChange).toHaveBeenCalledTimes(2);
    expect(onAnimationStateChange).toHaveBeenLastCalledWith(false);
  });

  it('scales hitSlop to keep at least a 44pt effective touch target on 4-pawn stacks', async () => {
    const initial = createTwoPlayerMatch();
    const pawns = initial.pawns.map((pawn) => {
      if (pawn.color === 'red') {
        return { ...pawn, progress: 8 };
      }
      return pawn;
    });
    const state = {
      ...initial,
      pawns,
      phase: 'awaiting_move' as const,
      lastRoll: 3,
      turnCount: 1,
    };

    await render(<LudoBoard state={state} boardSize={300} onSelectPawn={jest.fn()} />);

    const redPawn = pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const pressable = screen.getByTestId(`pawn-${redPawn.id}`);
    const hitSlop = pressable.props.hitSlop as number;
    const pawnSize = Math.max(20, Math.round((300 / 15) * 0.92));
    const stackScale = 0.66;
    expect((pawnSize + hitSlop * 2) * stackScale).toBeGreaterThanOrEqual(44);
  });

  it('releases the animation lock if boardSize changes while a move animation is in flight', async () => {
    const springSpy = jest
      .spyOn(Reanimated, 'withSpring')
      .mockImplementation((value) => value);
    const timingSpy = jest
      .spyOn(Reanimated, 'withTiming')
      .mockImplementation((value) => value);
    const initial = createTwoPlayerMatch();
    const movingPawn = initial.pawns.find((p) => p.color === 'red' && p.id.endsWith('-0'))!;
    const movedState = {
      ...initial,
      turnCount: 2,
      pawns: initial.pawns.map((p) => (p.id === movingPawn.id ? { ...p, progress: 5 } : p)),
    };
    const events: GameEvent[] = [
      {
        type: 'pawn_moved',
        playerId: movingPawn.playerId,
        pawnId: movingPawn.id,
        fromProgress: 2,
        toProgress: 5,
      },
    ];
    const onAnimationStateChange = jest.fn();

    const { rerender } = await render(
      <LudoBoard
        state={movedState}
        boardSize={300}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );
    expect(onAnimationStateChange).toHaveBeenCalledWith(true);
    expect(onAnimationStateChange).not.toHaveBeenCalledWith(false);

    await rerender(
      <LudoBoard
        state={movedState}
        boardSize={340}
        lastEvents={events}
        onSelectPawn={jest.fn()}
        onAnimationStateChange={onAnimationStateChange}
      />
    );

    expect(onAnimationStateChange).toHaveBeenLastCalledWith(false);
    springSpy.mockRestore();
    timingSpy.mockRestore();
  });

  it('renders active-yard glow and landing preview markers (normal and cut) when >= 2 moves exist', async () => {
    const base = createTwoPlayerMatch();
    // red-0 at 25 rolling 2 lands on outer tile 27 (yellow-0 at progress 1 -> cut!).
    // red-1 at 5 rolling 2 lands on outer tile 7 (normal).
    const state = {
      ...base,
      phase: 'awaiting_move' as const,
      lastRoll: 2,
      pawns: base.pawns.map((pawn) => {
        if (pawn.id === 'red-0') return { ...pawn, progress: 25 };
        if (pawn.id === 'red-1') return { ...pawn, progress: 5 };
        if (pawn.id === 'yellow-0') return { ...pawn, progress: 1 };
        return pawn;
      }),
    };

    const { rerender } = await render(
      <LudoBoard state={state} boardSize={320} onSelectPawn={jest.fn()} />
    );
    expect(screen.getByTestId('active-yard-glow-red')).toBeTruthy();
    expect(screen.getByTestId('shadow-red-0')).toBeTruthy();
    expect(STEP_DURATION_MS).toBe(100);
    expect(DEPLOY_DURATION_MS).toBe(200);
    expect(screen.getByTestId('landing-preview-layer')).toBeTruthy();
    expect(screen.getByTestId('landing-preview-cut')).toBeTruthy();
    expect(screen.getByTestId('landing-preview-normal')).toBeTruthy();

    await rerender(
      <LudoBoard
        state={{ ...state, rankings: ['p2'] }}
        boardSize={320}
        disabled
        onSelectPawn={jest.fn()}
      />
    );
    expect(screen.queryByTestId('landing-preview-layer')).toBeNull();
    expect(screen.getByTestId('yard-rank-yellow')).toHaveTextContent('1st');
  });

  it('renders distinct safe shield and gold finish star landing preview markers', async () => {
    const base = createTwoPlayerMatch();
    // red-0 at 6 rolling 2 -> outer tile 8 (safe star).
    // red-1 at 54 rolling 2 -> FINISH_PROGRESS (56, home).
    const state = {
      ...base,
      phase: 'awaiting_move' as const,
      lastRoll: 2,
      pawns: base.pawns.map((pawn) => {
        if (pawn.id === 'red-0') return { ...pawn, progress: 6 };
        if (pawn.id === 'red-1') return { ...pawn, progress: 54 };
        return pawn;
      }),
    };

    await render(<LudoBoard state={state} boardSize={320} onSelectPawn={jest.fn()} />);
    expect(screen.getByTestId('landing-preview-safe-icon')).toBeTruthy();
    expect(screen.getByTestId('landing-preview-home-icon')).toBeTruthy();
  });
});
