import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LudoBoard } from '@/components/board/LudoBoard';
import { TactileDie } from '@/components/dice/TactileDie';
import { type GameEvent, type MatchState, applyMove, createMatch, rollDice } from '@/engine';
import { useMatchFeedback } from '@/feedback/sound-haptics';
import {
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from '@/storage/match-storage';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

const INITIAL_SEED = 20261228;

function createInitialMatch(): MatchState {
  return createMatch({
    seed: INITIAL_SEED,
    players: [
      { id: 'p1', name: 'Player 1', color: 'red', kind: 'human' },
      { id: 'p2', name: 'Player 2', color: 'yellow', kind: 'human' },
    ],
  });
}

function getStatusPrompt(
  match: MatchState,
  lastEvents: readonly GameEvent[],
  hydrated: boolean
): string {
  if (!hydrated) {
    return 'Loading match...';
  }
  if (match.phase === 'finished') {
    const winnerId = match.rankings[0];
    const winner = match.players.find((player) => player.id === winnerId);
    return winner ? `${winner.name} wins! Tap die for rematch` : 'Match finished! Tap die';
  }
  if (match.phase === 'awaiting_move') {
    return 'Tap a highlighted pawn';
  }
  if (lastEvents.some((event) => event.type === 'turn_forfeited')) {
    return 'Triple 6! Turn forfeited';
  }
  if (lastEvents.some((event) => event.type === 'turn_skipped')) {
    return 'Skipped — no legal moves';
  }
  if (lastEvents.some((event) => event.type === 'pawn_captured')) {
    return 'Captured! Bonus roll';
  }
  const bonusEvent = lastEvents.find((event) => event.type === 'bonus_roll_granted');
  if (bonusEvent?.reason === 'pawn_finished') {
    return 'Pawn home! Bonus roll';
  }
  if (bonusEvent?.reason === 'rolled_six') {
    return 'Rolled 6! Roll again';
  }
  return 'Tap die to roll';
}

export function HomeScreen() {
  const { width, height } = useWindowDimensions();
  const [match, setMatch] = useState<MatchState>(createInitialMatch);
  const matchRef = useRef<MatchState>(match);
  const [lastEvents, setLastEvents] = useState<readonly GameEvent[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [isDieRolling, setIsDieRolling] = useState(false);
  const [isBoardAnimating, setIsBoardAnimating] = useState(false);
  const [rollNonce, setRollNonce] = useState(0);

  const dieRollingRef = useRef(false);
  const boardAnimatingRef = useRef(false);
  const playEvents = useMatchFeedback(soundEnabled, true);

  useEffect(() => {
    let active = true;
    loadMatchSnapshot()
      .then((saved) => {
        if (active && saved !== null) {
          matchRef.current = saved;
          setMatch(saved);
        }
      })
      .catch(() => {
        // Fallback to initial match state if local storage read fails.
      })
      .finally(() => {
        if (active) {
          setHydrated(true);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  const handleDieAnimationEnd = useCallback(() => {
    dieRollingRef.current = false;
    setIsDieRolling(false);
  }, []);

  const handleBoardAnimationStateChange = useCallback((animating: boolean) => {
    boardAnimatingRef.current = animating;
    setIsBoardAnimating(animating);
  }, []);

  function handleRoll() {
    if (!hydrated || dieRollingRef.current || boardAnimatingRef.current) {
      return;
    }
    const base = matchRef.current.phase === 'finished' ? createInitialMatch() : matchRef.current;
    const rolled = rollDice(base);
    if (!rolled.ok) {
      return;
    }

    dieRollingRef.current = true;
    matchRef.current = rolled.state;
    setIsDieRolling(true);
    setRollNonce((nonce) => nonce + 1);
    setMatch(rolled.state);
    setLastEvents(rolled.events);
    void saveMatchSnapshot(rolled.state).catch(() => {});
    playEvents(rolled.events);
  }

  function handleSelectPawn(pawnId: string) {
    if (!hydrated || dieRollingRef.current || boardAnimatingRef.current) {
      return;
    }
    const moved = applyMove(matchRef.current, pawnId);
    if (!moved.ok) {
      return;
    }

    const hasMove = moved.events.some((event) => event.type === 'pawn_moved');
    if (hasMove) {
      boardAnimatingRef.current = true;
      setIsBoardAnimating(true);
    }
    matchRef.current = moved.state;
    setMatch(moved.state);
    setLastEvents(moved.events);
    void saveMatchSnapshot(moved.state).catch(() => {});
    playEvents(moved.events);
  }

  function handleReset() {
    if (!hydrated) {
      return;
    }
    dieRollingRef.current = false;
    boardAnimatingRef.current = false;
    setIsDieRolling(false);
    setIsBoardAnimating(false);
    const fresh = createInitialMatch();
    matchRef.current = fresh;
    setMatch(fresh);
    setLastEvents([]);
    void clearMatchSnapshot().catch(() => {});
  }

  function handleToggleSound() {
    setSoundEnabled((prev) => !prev);
  }

  const activePlayer = match.players[match.currentPlayerIndex] ?? match.players[0];
  const winnerPlayer =
    match.phase === 'finished'
      ? match.players.find((player) => player.id === match.rankings[0]) ?? activePlayer
      : activePlayer;
  const activePalette = playerPalette[winnerPlayer.color];
  const statusPrompt = getStatusPrompt(match, lastEvents, hydrated);
  const boardSize = Math.max(
    240,
    Math.min(width - spacing.md * 2 - 20, height * 0.56, 420)
  );
  const dieDisabled =
    !hydrated ||
    isBoardAnimating ||
    match.phase === 'awaiting_move' ||
    match.phase === 'awaiting_prompt';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        {/* Top bar */}
        <View style={styles.header}>
          <View>
            <Text role="heading" style={styles.title}>
              Ludo
            </Text>
            <View
              style={[
                styles.turnPill,
                { borderColor: activePalette.fill, backgroundColor: activePalette.soft },
              ]}
            >
              <View style={[styles.turnDot, { backgroundColor: activePalette.fill }]} />
              <Text style={styles.turnText}>
                {match.phase === 'finished' ? `${winnerPlayer.name} wins` : `${activePlayer.name}`}
              </Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <Pressable
              role="button"
              aria-label={soundEnabled ? 'Mute sound' : 'Unmute sound'}
              aria-checked={soundEnabled}
              onPress={handleToggleSound}
              style={({ pressed }) => [styles.iconButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.iconButtonText}>{soundEnabled ? 'SFX On' : 'Muted'}</Text>
            </Pressable>

            <Pressable
              role="button"
              aria-label="Reset match"
              aria-disabled={!hydrated}
              disabled={!hydrated}
              onPress={handleReset}
              style={({ pressed }) => [
                styles.iconButton,
                !hydrated && styles.buttonDisabled,
                pressed && hydrated && styles.buttonPressed,
              ]}
            >
              <Text style={styles.iconButtonText}>Reset</Text>
            </Pressable>
          </View>
        </View>

        {/* Tabletop board */}
        <View style={styles.boardArea}>
          <LudoBoard
            state={match}
            boardSize={boardSize}
            lastEvents={lastEvents}
            onSelectPawn={handleSelectPawn}
            onAnimationStateChange={handleBoardAnimationStateChange}
            disabled={!hydrated || isDieRolling || isBoardAnimating}
          />
        </View>

        {/* Bottom dice tray */}
        <View style={[styles.tray, shadows.board]}>
          <TactileDie
            value={match.lastRoll}
            accentColor={activePalette.fill}
            disabled={dieDisabled}
            rolling={isDieRolling}
            rollNonce={rollNonce}
            playerName={activePlayer.name}
            onRoll={handleRoll}
            onRollAnimationEnd={handleDieAnimationEnd}
          />

          <View style={styles.trayInfo}>
            <Text style={styles.statusText}>{statusPrompt}</Text>
            <Text style={styles.metaText}>
              {match.lastRoll === null ? `Turns: ${match.turnCount}` : `Last roll: ${match.lastRoll} · Turns: ${match.turnCount}`}
            </Text>
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.tabletop,
  },
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.6,
  },
  turnPill: {
    marginTop: spacing.xs,
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: spacing.xs + 2,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1.5,
  },
  turnDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  turnText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs + 2,
  },
  iconButton: {
    minHeight: 44,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
  },
  iconButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  boardArea: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tray: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    paddingVertical: spacing.sm + 4,
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    borderColor: colors.tabletopEdge,
    gap: spacing.md,
  },
  trayInfo: {
    flex: 1,
    gap: spacing.xs,
  },
  statusText: {
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  metaText: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  buttonPressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.92,
  },
  buttonDisabled: {
    opacity: 0.55,
  },
});
