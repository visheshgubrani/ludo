import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

import { LudoBoard } from '@/components/board/LudoBoard';
import { TactileDie } from '@/components/dice/TactileDie';
import {
  ChallengePromptModal,
  formatPromptOutcomeStatus,
} from '@/components/match/ChallengePromptModal';
import { PodiumModal } from '@/components/match/PodiumModal';
import { TurnHud, type OnlineSeatPresence } from '@/components/match/TurnHud';
import type {
  GameEvent,
  MatchState,
  PlayerState,
  TruthOrDarePlayerOutcome,
} from '@/engine';
import type { RoomSnapshot } from '@/protocol';
import type { RoomConnectionStatus } from '@/state/room-socket';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export interface RoomMatchViewProps {
  readonly room: RoomSnapshot;
  readonly match: MatchState;
  readonly localPlayerId: string;
  readonly activePlayer: PlayerState;
  readonly isMyTurn: boolean;
  readonly isPromptActor: boolean;
  readonly promptPending: boolean;
  readonly lastEvents: readonly GameEvent[];
  readonly connectionStatus: RoomConnectionStatus;
  readonly isDieRolling: boolean;
  readonly isBoardAnimating: boolean;
  readonly rollNonce: number;
  readonly dieDisabled: boolean;
  readonly boardDisabled: boolean;
  readonly actionError: string | null;
  readonly onRoll: () => void;
  readonly onSelectPawn: (pawnId: string) => void;
  readonly onResolveChallenge: (outcome: TruthOrDarePlayerOutcome) => void;
  readonly onDieAnimationEnd: () => void;
  readonly onBoardAnimationStateChange: (animating: boolean) => void;
  readonly onOpenSettings: () => void;
  readonly onLeave: () => void;
}

function getOnlineStatusPrompt(
  match: MatchState,
  activePlayer: PlayerState,
  isMyTurn: boolean,
  activeSeatBot: boolean,
  activeSeatOffline: boolean,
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
  if (!isMyTurn) {
    if (activeSeatBot) return `Bot playing for ${activePlayer.name}…`;
    if (activeSeatOffline) return `Waiting for ${activePlayer.name} to reconnect…`;
    return match.phase === 'awaiting_move'
      ? `${activePlayer.name} is moving…`
      : `${activePlayer.name}'s turn`;
  }
  if (match.phase === 'awaiting_move') return 'Tap a highlighted pawn';
  if (lastEvents.some((event) => event.type === 'turn_forfeited')) return 'Triple 6! Turn forfeited';
  if (lastEvents.some((event) => event.type === 'turn_skipped')) return 'Skipped — no legal moves';
  if (lastEvents.some((event) => event.type === 'pawn_captured')) return 'Captured! Bonus roll';
  const bonus = lastEvents.find((event) => event.type === 'bonus_roll_granted');
  if (bonus?.reason === 'pawn_finished') return 'Pawn home! Bonus roll';
  if (bonus?.reason === 'rolled_six') return 'Rolled 6! Roll again';
  return 'Your turn — tap die to roll';
}

export function RoomMatchView({
  room,
  match,
  localPlayerId,
  activePlayer,
  isMyTurn,
  isPromptActor,
  promptPending,
  lastEvents,
  connectionStatus,
  isDieRolling,
  isBoardAnimating,
  rollNonce,
  dieDisabled,
  boardDisabled,
  actionError,
  onRoll,
  onSelectPawn,
  onResolveChallenge,
  onDieAnimationEnd,
  onBoardAnimationStateChange,
  onOpenSettings,
  onLeave,
}: RoomMatchViewProps) {
  const { width, height } = useWindowDimensions();
  const winnerPlayer =
    match.phase === 'finished'
      ? (match.players.find((player) => player.id === match.rankings[0]) ?? activePlayer)
      : activePlayer;
  const activePalette = playerPalette[winnerPlayer.color];
  const boardSize = Math.max(240, Math.min(width - spacing.md * 2 - 20, height * 0.48, 420));

  const onlineSeats: Record<string, OnlineSeatPresence> = {};
  for (const seat of room.seats) {
    onlineSeats[seat.playerId] = {
      isLocal: seat.playerId === localPlayerId,
      connected: seat.connected,
      botTakeover: seat.botTakeover,
    };
  }

  const activeSeat = room.seats.find((seat) => seat.playerId === activePlayer.id);
  const prompt = getOnlineStatusPrompt(
    match,
    activePlayer,
    isMyTurn,
    Boolean(activeSeat?.botTakeover),
    Boolean(activeSeat && !activeSeat.connected),
    lastEvents
  );

  return (
    <View style={styles.container} testID="room-match-view">
      <View style={styles.header}>
        <Pressable
          role="button"
          aria-label="Leave room"
          onPress={onLeave}
          style={({ pressed }) => [styles.headerButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.headerButtonText}>Leave</Text>
        </Pressable>

        <View style={styles.codePill}>
          <Text style={styles.codePillText}>{room.code}</Text>
        </View>

        <Pressable
          role="button"
          aria-label="Open settings"
          onPress={onOpenSettings}
          style={({ pressed }) => [styles.headerButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.headerButtonText}>Settings</Text>
        </Pressable>
      </View>

      {connectionStatus === 'reconnecting' ? (
        <View style={styles.banner} testID="room-reconnecting-banner">
          <Text style={styles.bannerText}>Reconnecting…</Text>
        </View>
      ) : null}

      {actionError !== null ? (
        <View style={styles.errorBanner} testID="room-action-error">
          <Text style={styles.errorBannerText}>{actionError}</Text>
        </View>
      ) : null}

      <TurnHud
        players={match.players}
        pawns={match.pawns}
        currentPlayerIndex={match.currentPlayerIndex}
        rankings={match.rankings}
        phase={match.phase}
        onlineSeats={onlineSeats}
      />

      <View style={styles.boardArea}>
        <LudoBoard
          state={match}
          boardSize={boardSize}
          lastEvents={lastEvents}
          onSelectPawn={onSelectPawn}
          onAnimationStateChange={onBoardAnimationStateChange}
          disabled={boardDisabled}
        />
      </View>

      <View style={[styles.tray, shadows.board]}>
        <TactileDie
          value={match.lastRoll}
          accentColor={activePalette.fill}
          disabled={dieDisabled}
          rolling={isDieRolling}
          rollNonce={rollNonce}
          playerName={activePlayer.name}
          onRoll={onRoll}
          onRollAnimationEnd={onDieAnimationEnd}
        />
        <View style={styles.trayInfo}>
          <Text style={styles.statusText}>{prompt}</Text>
          <Text style={styles.metaText}>
            {match.lastRoll === null
              ? `Turns: ${match.turnCount}`
              : `Last roll: ${match.lastRoll} · Turns: ${match.turnCount}`}
          </Text>
        </View>
      </View>

      <PodiumModal
        visible={match.phase === 'finished'}
        players={match.players}
        rankings={match.rankings}
        turnCount={match.turnCount}
        onBackToLobby={onLeave}
      />

      <ChallengePromptModal
        visible={
          match.phase === 'awaiting_prompt' && match.pendingPrompt !== null && !isBoardAnimating
        }
        prompt={match.pendingPrompt}
        players={match.players}
        canAct={isPromptActor && connectionStatus === 'connected'}
        submitting={promptPending}
        deadlineMs={room.promptDeadlineMs}
        errorMessage={actionError}
        onResolve={onResolveChallenge}
      />
    </View>
  );
}

const styles = StyleSheet.create({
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
    gap: spacing.xs + 2,
  },
  headerButton: {
    minHeight: 44,
    paddingHorizontal: spacing.sm + 4,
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
  codePill: {
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
  },
  codePillText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: 1.4,
    fontVariant: ['tabular-nums'],
  },
  banner: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.md,
    backgroundColor: colors.yellowSoft,
    borderWidth: 1.5,
    borderColor: colors.yellowDark,
    alignItems: 'center',
  },
  bannerText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.ink,
  },
  errorBanner: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.md,
    backgroundColor: colors.redSoft,
    borderWidth: 1.5,
    borderColor: colors.red,
    alignItems: 'center',
  },
  errorBannerText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.redDark,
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
    borderCurve: 'continuous',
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
    fontVariant: ['tabular-nums'],
  },
  buttonPressed: {
    transform: [{ scale: 0.96 }],
    opacity: 0.92,
  },
});
