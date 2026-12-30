import { useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { LudoBoard } from '@/components/board/LudoBoard';
import {
  ChallengePromptModal,
  formatPromptOutcomeStatus,
} from '@/components/match/ChallengePromptModal';
import { PodiumModal } from '@/components/match/PodiumModal';
import { CornerPodRow } from '@/components/match/TurnHud';
import { type GameEvent, type MatchState, type PlayerState, getVariantMeta } from '@/engine';
import { useMatchController } from '@/state/match-controller';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

function getStatusPrompt(
  match: MatchState,
  activePlayer: PlayerState,
  isCpuTurn: boolean,
  lastEvents: readonly GameEvent[]
): string {
  if (match.phase === 'finished') {
    const winnerId = match.rankings[0];
    const winner = match.players.find((player) => player.id === winnerId);
    return winner ? `${winner.name} wins!` : 'Match finished';
  }
  if (match.phase === 'awaiting_prompt') {
    return 'Paused for challenge';
  }
  const resolved = lastEvents.find((event) => event.type === 'prompt_resolved');
  if (resolved) {
    const actorName =
      match.players.find((player) => player.id === resolved.actorPlayerId)?.name ?? 'Player';
    return formatPromptOutcomeStatus(actorName, resolved.outcome);
  }
  if (isCpuTurn) {
    return match.phase === 'awaiting_move'
      ? `${activePlayer.name} is moving…`
      : `${activePlayer.name} is rolling…`;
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

export function MatchScreen() {
  const router = useRouter();
  const isFocused = useIsFocused();
  const { width, height } = useWindowDimensions();

  const {
    match,
    hydrated,
    lastEvents,
    isDieRolling,
    isBoardAnimating,
    rollNonce,
    activePlayer,
    isCpuTurn,
    dieDisabled,
    boardDisabled,
    roll,
    selectPawn,
    resolveChallenge,
    rematch,
    resetMatch,
    discardMatch,
    handleDieAnimationEnd,
    handleBoardAnimationStateChange,
  } = useMatchController({ isFocused });

  const exitingRef = useRef(false);

  useEffect(() => {
    if (hydrated && match === null && !exitingRef.current) {
      router.replace('/');
    }
  }, [hydrated, match, router]);

  if (!hydrated || !match || !activePlayer) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.loading} testID="match-loading">
          <Text style={styles.loadingTitle}>Ludo</Text>
          <Text style={styles.loadingMeta}>Loading match...</Text>
        </View>
      </SafeAreaView>
    );
  }

  const winnerPlayer =
    match.phase === 'finished'
      ? (match.players.find((player) => player.id === match.rankings[0]) ?? activePlayer)
      : activePlayer;
  const activePalette = playerPalette[winnerPlayer.color];
  const statusPrompt = getStatusPrompt(match, activePlayer, isCpuTurn, lastEvents);
  const boardSize = Math.max(
    260,
    Math.min(width - 16, height * 0.58, 460)
  );
  const cornerDieProps = {
    value: match.lastRoll,
    disabled: dieDisabled,
    rolling: isDieRolling,
    rollNonce,
    consecutiveSixes: match.consecutiveSixes,
    forfeited: lastEvents.some((event) => event.type === 'turn_forfeited'),
    onRoll: roll,
    onRollAnimationEnd: handleDieAnimationEnd,
  };

  async function handlePodiumLobby() {
    if (exitingRef.current) {
      return;
    }
    exitingRef.current = true;
    await discardMatch();
    router.replace('/');
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <View style={styles.header}>
          <View style={styles.headerSide}>
            <Pressable
              role="button"
              aria-label="Back to lobby"
              onPress={() => router.replace({ pathname: '/', params: { skipAutoResume: '1' } })}
              style={({ pressed }) => [styles.headerButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.headerButtonText}>Lobby</Text>
            </Pressable>
          </View>

          <View style={styles.titleBlock}>
            <Text role="heading" style={styles.title}>
              Ludo
            </Text>
            <View style={styles.pillRow}>
              {match.variantId !== 'classic' ? (
                <View style={styles.variantPill} testID="match-variant-badge">
                  <Text style={styles.variantPillText}>
                    {getVariantMeta(match.variantId)?.shortName ?? match.variantId}
                  </Text>
                </View>
              ) : null}
              {match.pacingMode === 'balanced' ? (
                <View style={styles.variantPill} testID="match-pace-badge">
                  <Text style={styles.variantPillText}>Balanced</Text>
                </View>
              ) : null}
            </View>
          </View>

          <View style={styles.headerSideRight}>
            <Pressable
              role="button"
              aria-label="Open settings"
              onPress={() => router.push('/settings')}
              style={({ pressed }) => [styles.headerButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.headerButtonText}>Settings</Text>
            </Pressable>

            <Pressable
              role="button"
              aria-label="Reset match"
              onPress={resetMatch}
              style={({ pressed }) => [styles.headerButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.headerButtonText}>Reset</Text>
            </Pressable>
          </View>
        </View>

        <View style={styles.tabletopGroup}>
          <CornerPodRow
            colors={['green', 'yellow']}
            players={match.players}
            pawns={match.pawns}
            currentPlayerIndex={match.currentPlayerIndex}
            rankings={match.rankings}
            phase={match.phase}
            dieProps={cornerDieProps}
          />

          <View style={styles.boardArea}>
            <LudoBoard
              state={match}
              boardSize={boardSize}
              lastEvents={lastEvents}
              onSelectPawn={selectPawn}
              onAnimationStateChange={handleBoardAnimationStateChange}
              disabled={boardDisabled}
            />
          </View>

          <CornerPodRow
            colors={['red', 'blue']}
            players={match.players}
            pawns={match.pawns}
            currentPlayerIndex={match.currentPlayerIndex}
            rankings={match.rankings}
            phase={match.phase}
            dieProps={cornerDieProps}
          />
        </View>

        <View
          style={[
            styles.statusBar,
            shadows.board,
            { borderColor: activePalette.fill },
          ]}
        >
          <Text style={styles.statusText} numberOfLines={1}>
            {statusPrompt}
          </Text>
          <Text style={styles.metaText}>
            {match.lastRoll === null
              ? `Turns: ${match.turnCount}`
              : `Last: ${match.lastRoll} · T${match.turnCount}`}
          </Text>
        </View>
      </View>

      <PodiumModal
        visible={match.phase === 'finished'}
        players={match.players}
        rankings={match.rankings}
        turnCount={match.turnCount}
        statsByPlayer={match.statsByPlayer}
        onPlayAgain={rematch}
        onBackToLobby={() => {
          void handlePodiumLobby();
        }}
      />

      <ChallengePromptModal
        visible={
          match.phase === 'awaiting_prompt' && match.pendingPrompt !== null && !isBoardAnimating
        }
        prompt={match.pendingPrompt}
        players={match.players}
        canAct={
          match.players.find((player) => player.id === match.pendingPrompt?.actorPlayerId)?.kind !==
          'cpu'
        }
        onResolve={resolveChallenge}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.tabletop,
  },
  loading: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  loadingTitle: {
    fontSize: 32,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.6,
  },
  loadingMeta: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  container: {
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: spacing.xs + 4,
    paddingVertical: spacing.xs + 2,
    gap: spacing.xs + 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs + 2,
  },
  titleBlock: {
    alignItems: 'center',
    gap: 2,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.4,
  },
  variantPill: {
    paddingHorizontal: spacing.xs + 4,
    paddingVertical: 1,
    borderRadius: radii.pill,
    backgroundColor: colors.blueSoft,
    borderWidth: 1,
    borderColor: colors.blue,
  },
  variantPillText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.blueDark,
  },
  headerSide: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  headerSideRight: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.xs + 2,
  },
  headerButton: {
    minHeight: 44,
    paddingHorizontal: spacing.sm + 2,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
  },
  headerButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  tabletopGroup: {
    flex: 1,
    justifyContent: 'center',
    gap: spacing.sm + 2,
  },
  boardArea: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.boardSurface,
    borderRadius: radii.pill,
    paddingVertical: spacing.xs + 4,
    paddingHorizontal: spacing.md,
    borderWidth: 2,
    gap: spacing.sm,
  },
  statusText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '800',
    color: colors.ink,
  },
  metaText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  buttonPressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.92,
  },
});
