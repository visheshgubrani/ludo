import { render, screen, userEvent } from '@testing-library/react-native';
import * as Reanimated from 'react-native-reanimated';

import type { PlayerState } from '@/engine';

import { PodiumModal } from './PodiumModal';

const players: readonly PlayerState[] = [
  { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
  { id: 'p2', name: 'Bot', color: 'yellow', kind: 'cpu' },
  { id: 'p3', name: 'Cara', color: 'green', kind: 'human' },
];

describe('PodiumModal', () => {
  beforeEach(() => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(false);
  });

  it('displays winner banner, ordered rankings, and fires Play Again / Back to Lobby', async () => {
    const onPlayAgain = jest.fn();
    const onBackToLobby = jest.fn();
    const user = userEvent.setup();

    await render(
      <PodiumModal
        visible
        players={players}
        rankings={['p2', 'p1', 'p3']}
        turnCount={48}
        onPlayAgain={onPlayAgain}
        onBackToLobby={onBackToLobby}
      />
    );

    expect(screen.getByText('Bot Wins!')).toBeOnTheScreen();
    expect(screen.getByText('Turns: 48')).toBeOnTheScreen();
    expect(screen.getByTestId('podium-rank-1')).toHaveTextContent(/1st.*Bot.*CPU/);
    expect(screen.getByTestId('podium-rank-2')).toHaveTextContent(/2nd.*Alice.*Human/);
    expect(screen.getByTestId('podium-rank-3')).toHaveTextContent(/3rd.*Cara.*Human/);

    await user.press(screen.getByRole('button', { name: 'Play Again' }));
    await user.press(screen.getByRole('button', { name: 'Back to Lobby' }));
    expect(onPlayAgain).toHaveBeenCalledTimes(1);
    expect(onBackToLobby).toHaveBeenCalledTimes(1);
  });

  it('disables modal fade animation when reduced motion is enabled', async () => {
    jest.mocked(Reanimated.useReducedMotion).mockReturnValue(true);

    await render(
      <PodiumModal
        visible
        players={players}
        rankings={['p1', 'p2', 'p3']}
        turnCount={20}
        onPlayAgain={jest.fn()}
        onBackToLobby={jest.fn()}
      />
    );

    expect(screen.getByTestId('podium-modal-overlay').props.animationType).toBe('none');
  });

  it('omits Play Again button when onPlayAgain is not provided', async () => {
    const onBackToLobby = jest.fn();
    const user = userEvent.setup();

    await render(
      <PodiumModal
        visible
        players={players}
        rankings={['p1', 'p2', 'p3']}
        turnCount={20}
        onBackToLobby={onBackToLobby}
      />
    );

    expect(screen.queryByRole('button', { name: 'Play Again' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Back to Lobby' }));
    expect(onBackToLobby).toHaveBeenCalledTimes(1);
  });
});
