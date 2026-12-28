import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useReducedMotion } from 'react-native-reanimated';

import type { PendingPrompt, PlayerState } from '@/engine';

import { ChallengePromptModal } from './ChallengePromptModal';

jest.mock('react-native-reanimated', () => ({
  useReducedMotion: jest.fn(() => false),
}));

const PLAYERS: readonly PlayerState[] = [
  { id: 'p1', name: 'Alice', color: 'red', kind: 'human' },
  { id: 'p2', name: 'Bob', color: 'yellow', kind: 'human' },
];

function makePrompt(id = 'tod-1'): PendingPrompt {
  return {
    id,
    type: 'truth_or_dare',
    actorPlayerId: 'p2',
    targetPlayerId: 'p1',
    payload: {
      tile: 5,
      attackerPawnId: 'red-0',
      capturedPawnId: 'yellow-0',
      truthId: 'truth-01',
      truthText: 'What is your funniest text?',
      dareId: 'dare-01',
      dareText: 'Speak like a commentator.',
    },
  };
}

describe('ChallengePromptModal', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(1_000_000);
    jest.mocked(useReducedMotion).mockReturnValue(false);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('walks the active actor through Truth/Dare choice, reveal, Done, and Skip', async () => {
    const onResolve = jest.fn();
    const { rerender } = await render(
      <ChallengePromptModal
        visible
        prompt={makePrompt('tod-1')}
        players={PLAYERS}
        canAct
        onResolve={onResolve}
      />
    );

    expect(screen.getByText("Bob's Challenge")).toBeTruthy();
    expect(screen.getByText('Captured by Alice')).toBeTruthy();
    expect(screen.getByTestId('challenge-choice-view')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Choose Truth' }));
    });
    expect(screen.getByText('What is your funniest text?')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Done' }));
    });
    expect(onResolve).toHaveBeenCalledWith('truth_done');

    // Changing prompt.id resets choice back to the picker.
    await rerender(
      <ChallengePromptModal
        visible
        prompt={makePrompt('tod-2')}
        players={PLAYERS}
        canAct
        onResolve={onResolve}
      />
    );
    expect(screen.getByTestId('challenge-choice-view')).toBeTruthy();

    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Choose Dare' }));
    });
    expect(screen.getByText('Speak like a commentator.')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    });
    expect(onResolve).toHaveBeenCalledWith('skipped');
  });

  it('renders read-only spectator view with clamped live countdown', async () => {
    const onResolve = jest.fn();
    await render(
      <ChallengePromptModal
        visible
        prompt={makePrompt()}
        players={PLAYERS}
        canAct={false}
        deadlineMs={1_000_000 + 95_000}
        onResolve={onResolve}
      />
    );

    expect(screen.getByTestId('challenge-spectator-view')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Choose Truth' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Done' })).toBeNull();
    // Clamped to 60s max.
    expect(screen.getByText('60s left')).toBeTruthy();

    await act(async () => {
      jest.advanceTimersByTime(40_000);
    });
    expect(screen.getByText('55s left')).toBeTruthy();
  });

  it('disables buttons when submitting, displays errors, and respects reduced motion', async () => {
    jest.mocked(useReducedMotion).mockReturnValue(true);
    const onResolve = jest.fn();

    await render(
      <ChallengePromptModal
        visible
        prompt={makePrompt()}
        players={PLAYERS}
        canAct
        submitting
        errorMessage="Network error"
        onResolve={onResolve}
      />
    );

    expect(screen.getByTestId('challenge-prompt-overlay').props.animationType).toBe('none');
    expect(screen.getByText('Network error')).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByRole('button', { name: 'Choose Truth' }));
    });
    // Disabled while submitting so reveal view does not open.
    expect(screen.queryByTestId('challenge-reveal-view')).toBeNull();
  });
});
