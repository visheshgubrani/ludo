import { render, screen } from '@testing-library/react-native';

import { FINISH_PROGRESS, type MatchPhase, type PawnState, type PlayerState, createMatch } from '@/engine';

import { CornerPodRow, type OnlineSeatPresence } from './TurnHud';

function renderAllCorners(props: {
  players: readonly PlayerState[];
  pawns: readonly PawnState[];
  currentPlayerIndex: number;
  rankings: readonly string[];
  phase: MatchPhase;
  onlineSeats?: Readonly<Record<string, OnlineSeatPresence>>;
  dieProps?: { value: number | null; onRoll: () => void };
}) {
  return (
    <>
      <CornerPodRow colors={['green', 'yellow']} {...props} />
      <CornerPodRow colors={['red', 'blue']} {...props} />
    </>
  );
}

describe('CornerPodRow', () => {
  it('renders 2 players with active indicator, CPU tag, and finished pawn progress', async () => {
    const match = createMatch({
      seed: 1,
      players: [
        { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Bot', color: 'yellow', kind: 'cpu' },
      ],
    });
    const pawns = match.pawns.map((pawn) =>
      pawn.id === 'red-0' || pawn.id === 'red-1' ? { ...pawn, progress: FINISH_PROGRESS } : pawn
    );

    await render(
      renderAllCorners({
        players: match.players,
        pawns,
        currentPlayerIndex: 0,
        rankings: [],
        phase: 'awaiting_roll',
      })
    );

    expect(screen.getByTestId('hud-player-p1')).toBeSelected();
    expect(screen.getByTestId('hud-player-p2')).not.toBeSelected();
    expect(screen.getByText('Alice')).toBeOnTheScreen();
    expect(screen.getByText('Bot')).toBeOnTheScreen();
    expect(screen.getByText('2/4')).toBeOnTheScreen();
    expect(screen.getByText('0/4')).toBeOnTheScreen();
    expect(screen.getByText('CPU')).toBeOnTheScreen();
  });

  it('renders 4 players with rank badges and clears active selection when finished', async () => {
    const match = createMatch({
      seed: 2,
      players: [
        { id: 'p1', name: 'Red', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Green', color: 'green', kind: 'cpu' },
        { id: 'p3', name: 'Yellow', color: 'yellow', kind: 'human' },
        { id: 'p4', name: 'Blue', color: 'blue', kind: 'cpu' },
      ],
    });

    await render(
      renderAllCorners({
        players: match.players,
        pawns: match.pawns,
        currentPlayerIndex: 2,
        rankings: ['p2', 'p1'],
        phase: 'awaiting_roll',
      })
    );

    expect(screen.getByTestId('hud-player-p3')).toBeSelected();
    expect(screen.getByText('1st')).toBeOnTheScreen();
    expect(screen.getByText('2nd')).toBeOnTheScreen();

    await screen.rerender(
      renderAllCorners({
        players: match.players,
        pawns: match.pawns,
        currentPlayerIndex: 2,
        rankings: ['p2', 'p1', 'p3', 'p4'],
        phase: 'finished',
      })
    );

    expect(screen.getByTestId('hud-player-p3')).not.toBeSelected();
  });

  it('renders online seat presence badges with Bot > Offline > You > CPU priority', async () => {
    const match = createMatch({
      seed: 3,
      players: [
        { id: 'p1', name: 'Me', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Gone', color: 'green', kind: 'human' },
        { id: 'p3', name: 'Taken', color: 'yellow', kind: 'human' },
      ],
    });

    await render(
      renderAllCorners({
        players: match.players,
        pawns: match.pawns,
        currentPlayerIndex: 0,
        rankings: [],
        phase: 'awaiting_roll',
        onlineSeats: {
          p1: { isLocal: true, connected: true, botTakeover: false },
          p2: { connected: false, botTakeover: false },
          p3: { connected: false, botTakeover: true },
        },
      })
    );

    expect(screen.getByText('You')).toBeOnTheScreen();
    expect(screen.getByText('Offline')).toBeOnTheScreen();
    expect(screen.getByText('Bot')).toBeOnTheScreen();
  });

  it('renders 3-player CornerPodRow with a single die inside the active player pod', async () => {
    const match = createMatch({
      seed: 4,
      players: [
        { id: 'p1', name: 'Red', color: 'red', kind: 'human' },
        { id: 'p2', name: 'Green', color: 'green', kind: 'human' },
        { id: 'p3', name: 'Yellow', color: 'yellow', kind: 'cpu' },
      ],
    });

    await render(
      renderAllCorners({
        players: match.players,
        pawns: match.pawns,
        currentPlayerIndex: 1,
        rankings: [],
        phase: 'awaiting_roll',
        dieProps: { value: 4, onRoll: jest.fn() },
      })
    );

    expect(screen.getByTestId('hud-player-p1')).toBeOnTheScreen();
    expect(screen.getByTestId('hud-player-p2')).toBeSelected();
    expect(screen.getByTestId('hud-player-p3')).toBeOnTheScreen();
    expect(screen.getAllByTestId('tactile-die')).toHaveLength(1);
  });
});
