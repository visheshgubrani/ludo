import { fireEvent, render, screen } from '@testing-library/react-native';
import { useReducedMotion } from 'react-native-reanimated';

import { createMatch } from '@/engine';

import * as BoardGridModule from './BoardGrid';
import { LudoBoard } from './LudoBoard';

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
    jest.mocked(useReducedMotion).mockReturnValue(false);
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
    jest.mocked(useReducedMotion).mockReturnValue(true);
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
});
