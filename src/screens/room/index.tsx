import { useRouter } from 'expo-router';
import { useIsFocused } from 'expo-router/react-navigation';
import { useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useOnlineRoomController } from '@/state/online-room-controller';
import type { SocketFactory } from '@/state/room-socket';
import { colors, radii, shadows, spacing } from '@/theme/tokens';

import { RoomMatchView } from './RoomMatchView';
import { RoomWaitingView } from './RoomWaitingView';

export interface RoomScreenProps {
  readonly code: string;
  readonly serverUrl?: string;
  readonly socketFactory?: SocketFactory;
}

export function RoomScreen({ code, serverUrl, socketFactory }: RoomScreenProps) {
  const router = useRouter();
  const isFocused = useIsFocused();
  const exitingRef = useRef(false);

  const controller = useOnlineRoomController({
    code,
    isFocused,
    serverUrl,
    socketFactory,
  });

  async function handleExitToLobby() {
    if (exitingRef.current) {
      return;
    }
    exitingRef.current = true;
    await controller.leaveRoom();
    router.replace({ pathname: '/', params: { skipAutoResume: '1' } });
  }

  if (controller.terminalError !== null) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.center}>
          <View style={[styles.terminalCard, shadows.board]} testID="room-terminal-card">
            <Text role="heading" style={styles.terminalTitle}>
              Room Unavailable
            </Text>
            <Text style={styles.terminalMessage}>{controller.terminalError}</Text>
            <Pressable
              role="button"
              aria-label="Back to Lobby"
              onPress={() => void handleExitToLobby()}
              style={({ pressed }) => [styles.lobbyButton, pressed && styles.buttonPressed]}
            >
              <Text style={styles.lobbyButtonText}>Back to Lobby</Text>
            </Pressable>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  if (!controller.hydrated || controller.session === null || controller.room === null) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.center} testID="room-loading">
          <Text style={styles.loadingTitle}>Connecting…</Text>
          <Text style={styles.loadingMeta}>{code}</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (controller.room.status === 'lobby' || controller.match === null || controller.activePlayer === null) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <RoomWaitingView
          room={controller.room}
          localPlayerId={controller.session.playerId}
          localSeat={controller.localSeat}
          connectionStatus={controller.connectionStatus}
          actionError={controller.actionError}
          onToggleReady={controller.toggleReady}
          onStartMatch={controller.startMatch}
          onLeave={() => void handleExitToLobby()}
        />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <RoomMatchView
        room={controller.room}
        match={controller.match}
        localPlayerId={controller.session.playerId}
        activePlayer={controller.activePlayer}
        isMyTurn={controller.isMyTurn}
        isPromptActor={controller.isPromptActor}
        promptPending={controller.promptPending}
        lastEvents={controller.lastEvents}
        connectionStatus={controller.connectionStatus}
        isDieRolling={controller.isDieRolling}
        isBoardAnimating={controller.isBoardAnimating}
        rollNonce={controller.rollNonce}
        dieDisabled={controller.dieDisabled}
        boardDisabled={controller.boardDisabled}
        actionError={controller.actionError}
        onRoll={controller.roll}
        onSelectPawn={controller.selectPawn}
        onResolveChallenge={controller.resolveChallenge}
        onDieAnimationEnd={controller.handleDieAnimationEnd}
        onBoardAnimationStateChange={controller.handleBoardAnimationStateChange}
        onOpenSettings={() => router.push('/settings')}
        onLeave={() => void handleExitToLobby()}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.tabletop,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
    gap: spacing.xs,
  },
  loadingTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.ink,
  },
  loadingMeta: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.inkMuted,
    letterSpacing: 2,
    fontVariant: ['tabular-nums'],
  },
  terminalCard: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.boardFrameDark,
    padding: spacing.lg,
    gap: spacing.md,
    alignItems: 'center',
  },
  terminalTitle: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
  },
  terminalMessage: {
    fontSize: 15,
    fontWeight: '500',
    color: colors.inkMuted,
    textAlign: 'center',
  },
  lobbyButton: {
    minHeight: 48,
    minWidth: 180,
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lobbyButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.white,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
});
