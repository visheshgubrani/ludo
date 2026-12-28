import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { StoredRoomSession } from '@/storage/room-session-storage';
import { colors, radii, shadows, spacing } from '@/theme/tokens';

export interface RejoinRoomCardProps {
  readonly session: StoredRoomSession;
  readonly onRejoin: () => void;
  readonly onDismiss: () => void;
}

export function RejoinRoomCard({ session, onRejoin, onDismiss }: RejoinRoomCardProps) {
  return (
    <View style={[styles.card, shadows.board]} testID="rejoin-room-card">
      <View style={styles.header}>
        <Text style={styles.title}>Rejoin Room</Text>
        <View style={styles.codeBadge}>
          <Text style={styles.codeText}>{session.code}</Text>
        </View>
      </View>

      <Text style={styles.metaText} numberOfLines={1}>
        Playing as {session.nickname}
      </Text>

      <View style={styles.actions}>
        <Pressable
          role="button"
          aria-label="Rejoin room"
          onPress={onRejoin}
          style={({ pressed }) => [styles.rejoinButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.rejoinButtonText}>Rejoin</Text>
        </Pressable>
        <Pressable
          role="button"
          aria-label="Dismiss saved room"
          onPress={onDismiss}
          style={({ pressed }) => [styles.dismissButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.dismissButtonText}>Dismiss</Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.blue,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
  },
  codeBadge: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.blueDark,
  },
  codeText: {
    fontSize: 13,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: 1.2,
    fontVariant: ['tabular-nums'],
  },
  metaText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  actions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  rejoinButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
    borderWidth: 1.5,
    borderColor: colors.blueDark,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rejoinButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.white,
  },
  dismissButton: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dismissButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
});
