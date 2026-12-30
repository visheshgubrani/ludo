import { Pressable, ScrollView, Share, StyleSheet, Text, View } from 'react-native';

import { getVariantMeta } from '@/engine';
import type { RoomSeat, RoomSnapshot } from '@/protocol';
import type { RoomConnectionStatus } from '@/state/room-socket';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export interface RoomWaitingViewProps {
  readonly room: RoomSnapshot;
  readonly localPlayerId: string;
  readonly localSeat: RoomSeat | null;
  readonly connectionStatus: RoomConnectionStatus;
  readonly actionError: string | null;
  readonly onToggleReady: () => void;
  readonly onStartMatch: () => void;
  readonly onLeave: () => void;
}

export function RoomWaitingView({
  room,
  localPlayerId,
  localSeat,
  connectionStatus,
  actionError,
  onToggleReady,
  onStartMatch,
  onLeave,
}: RoomWaitingViewProps) {
  const isHost = localSeat?.isHost ?? false;
  const nonHostSeats = room.seats.filter((seat) => !seat.isHost);
  const canStart =
    connectionStatus === 'connected' &&
    isHost &&
    room.seats.length >= 2 &&
    nonHostSeats.every((seat) => seat.ready);

  const slots: (RoomSeat | null)[] = Array.from(
    { length: room.maxPlayers },
    (_, idx) => room.seats[idx] ?? null
  );

  async function handleShare() {
    try {
      await Share.share({
        message: `Join my Ludo room! Code: ${room.code}`,
      });
    } catch {
      // User dismissed or platform share unavailable.
    }
  }

  return (
    <ScrollView contentContainerStyle={styles.content} testID="room-waiting-view">
      <View style={styles.header}>
        <Pressable
          role="button"
          aria-label="Leave room"
          onPress={onLeave}
          style={({ pressed }) => [styles.headerButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.headerButtonText}>Leave</Text>
        </Pressable>
        <Text role="heading" style={styles.headerTitle}>
          Waiting Room
        </Text>
        <View style={styles.headerSpacer} />
      </View>

      {connectionStatus === 'reconnecting' ? (
        <View style={styles.banner} testID="room-reconnecting-banner">
          <Text style={styles.bannerText}>Reconnecting…</Text>
        </View>
      ) : null}

      <View style={[styles.card, shadows.board]}>
        <Text style={styles.codeLabel}>Room Code</Text>
        <Text style={styles.codeValue} testID="room-code-text">
          {room.code}
        </Text>
        <View style={styles.badgeRow}>
          <View style={styles.variantPill} testID="waiting-variant-badge">
            <Text style={styles.variantPillText}>
              {getVariantMeta(room.variantId)?.name ?? room.variantId}
            </Text>
          </View>
          <View style={styles.variantPill} testID="waiting-pace-badge">
            <Text style={styles.variantPillText}>
              {room.pacingMode === 'balanced' ? 'Balanced' : 'Classic'}
            </Text>
          </View>
        </View>
        <Pressable
          role="button"
          aria-label="Share room code"
          onPress={() => void handleShare()}
          style={({ pressed }) => [styles.shareButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.shareButtonText}>Share Code</Text>
        </Pressable>
      </View>

      <View style={[styles.card, shadows.board]}>
        <Text style={styles.sectionTitle}>
          Players ({room.seats.length}/{room.maxPlayers})
        </Text>
        <View style={styles.seatList}>
          {slots.map((seat, index) => {
            if (seat === null) {
              return (
                <View key={`open-${index}`} style={[styles.seatRow, styles.seatOpen]}>
                  <View style={styles.openDot} />
                  <Text style={styles.openText}>Waiting for player…</Text>
                </View>
              );
            }
            const palette = playerPalette[seat.color];
            const isLocal = seat.playerId === localPlayerId;
            return (
              <View
                key={seat.playerId}
                style={styles.seatRow}
                testID={`waiting-seat-${seat.playerId}`}
              >
                <View
                  style={[
                    styles.seatDot,
                    { backgroundColor: palette.fill, borderColor: palette.dark },
                  ]}
                />
                <Text style={styles.seatName} numberOfLines={1}>
                  {seat.name}
                </Text>
                <View style={styles.pillRow}>
                  {isLocal ? (
                    <View style={styles.pillMuted}>
                      <Text style={styles.pillMutedText}>You</Text>
                    </View>
                  ) : null}
                  {seat.isHost ? (
                    <View style={styles.pillHost}>
                      <Text style={styles.pillHostText}>Host</Text>
                    </View>
                  ) : null}
                  {!seat.connected ? (
                    <View style={styles.pillOffline}>
                      <Text style={styles.pillOfflineText}>Offline</Text>
                    </View>
                  ) : seat.ready ? (
                    <View style={styles.pillReady}>
                      <Text style={styles.pillReadyText}>Ready</Text>
                    </View>
                  ) : (
                    <View style={styles.pillMuted}>
                      <Text style={styles.pillMutedText}>Waiting</Text>
                    </View>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {actionError !== null ? <Text style={styles.errorText}>{actionError}</Text> : null}

        {isHost ? (
          <>
            {!canStart ? (
              <Text style={styles.hintText}>
                {room.seats.length < 2
                  ? 'Need at least 2 players to start'
                  : 'Waiting for all players to mark Ready'}
              </Text>
            ) : null}
            <Pressable
              role="button"
              aria-label="Start Match"
              aria-disabled={!canStart}
              disabled={!canStart}
              onPress={onStartMatch}
              style={({ pressed }) => [
                styles.primaryButton,
                !canStart && styles.buttonDisabled,
                pressed && canStart && styles.buttonPressed,
              ]}
            >
              <Text style={styles.primaryButtonText}>Start Match</Text>
            </Pressable>
          </>
        ) : (
          <Pressable
            role="button"
            aria-label={localSeat?.ready ? 'Mark Not Ready' : 'Mark Ready'}
            aria-disabled={connectionStatus !== 'connected'}
            disabled={connectionStatus !== 'connected'}
            onPress={onToggleReady}
            style={({ pressed }) => [
              localSeat?.ready ? styles.readyActiveButton : styles.primaryButton,
              connectionStatus !== 'connected' && styles.buttonDisabled,
              pressed && styles.buttonPressed,
            ]}
          >
            <Text style={styles.primaryButtonText}>
              {localSeat?.ready ? 'Ready ✓ (Tap to Unready)' : "I'm Ready"}
            </Text>
          </Pressable>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: colors.ink,
  },
  headerSpacer: {
    width: 68,
  },
  headerButton: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  banner: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.md,
    backgroundColor: colors.yellowSoft,
    borderWidth: 1.5,
    borderColor: colors.yellowDark,
    alignItems: 'center',
  },
  bannerText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  card: {
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.tabletopEdge,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  codeLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkMuted,
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  codeValue: {
    fontSize: 34,
    fontWeight: '900',
    color: colors.ink,
    textAlign: 'center',
    letterSpacing: 6,
    fontVariant: ['tabular-nums'],
  },
  badgeRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: spacing.xs + 2,
  },
  variantPill: {
    alignSelf: 'center',
    paddingHorizontal: spacing.sm + 4,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.blueSoft,
    borderWidth: 1.5,
    borderColor: colors.blue,
  },
  variantPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.blueDark,
  },
  shareButton: {
    minHeight: 44,
    alignSelf: 'center',
    paddingHorizontal: spacing.lg,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.blueDark,
    backgroundColor: colors.hudSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shareButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.blueDark,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.ink,
  },
  seatList: {
    gap: spacing.sm,
  },
  seatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radii.md,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
  },
  seatOpen: {
    opacity: 0.7,
    borderStyle: 'dashed',
  },
  seatDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
  },
  openDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1.5,
    borderColor: colors.inkMuted,
    borderStyle: 'dashed',
  },
  seatName: {
    flex: 1,
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  openText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  pillRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  pillHost: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
  },
  pillHostText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.white,
  },
  pillReady: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
  },
  pillReadyText: {
    fontSize: 10,
    fontWeight: '800',
    color: colors.white,
  },
  pillOffline: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.redSoft,
    borderWidth: 1,
    borderColor: colors.red,
  },
  pillOfflineText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.redDark,
  },
  pillMuted: {
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: radii.pill,
    backgroundColor: colors.boardSurface,
    borderWidth: 1,
    borderColor: colors.tabletopEdge,
  },
  pillMutedText: {
    fontSize: 10,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  hintText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.red,
    textAlign: 'center',
  },
  primaryButton: {
    minHeight: 50,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
    borderWidth: 1.5,
    borderColor: colors.blueDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  readyActiveButton: {
    minHeight: 50,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.greenDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.white,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
