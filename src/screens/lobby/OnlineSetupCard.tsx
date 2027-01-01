import { useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { type PacingMode, SUPPORTED_VARIANTS } from '@/engine';
import {
  MAX_NICKNAME_LENGTH,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  normalizeRoomCode,
  sanitizeNickname,
} from '@/protocol';
import { createOnlineRoom, joinOnlineRoom } from '@/state/room-api';
import { saveRoomSession } from '@/storage/room-session-storage';
import { colors, radii, shadows, spacing } from '@/theme/tokens';

import { PACING_MODES, PLAYER_COUNTS, type PlayerCount } from './LocalSetupCard';

export interface OnlineSetupCardProps {
  readonly onEnterRoom: (code: string) => void;
}

export function OnlineSetupCard({ onEnterRoom }: OnlineSetupCardProps) {
  const [nickname, setNickname] = useState('');
  const [maxPlayers, setMaxPlayers] = useState<PlayerCount>(2);
  const [variantId, setVariantId] = useState<string>('classic');
  const [pacingMode, setPacingMode] = useState<PacingMode>('balanced');
  const [roomCode, setRoomCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function handleCreate() {
    if (busyRef.current) {
      return;
    }
    const cleanNickname = sanitizeNickname(nickname);
    if (cleanNickname === null) {
      setErrorMessage('Enter a nickname (1–20 characters).');
      return;
    }

    busyRef.current = true;
    setBusy('create');
    setErrorMessage(null);
    try {
      const result = await createOnlineRoom({
        nickname: cleanNickname,
        maxPlayers,
        variantId,
        pacingMode,
      });
      if (!result.ok) {
        setErrorMessage(result.message);
        return;
      }
      await saveRoomSession({
        version: 1,
        code: result.value.code,
        playerId: result.value.playerId,
        sessionToken: result.value.sessionToken,
        nickname: cleanNickname,
      });
      onEnterRoom(result.value.code);
    } catch {
      setErrorMessage('Could not create room. Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  async function handleJoin() {
    if (busyRef.current) {
      return;
    }
    const cleanNickname = sanitizeNickname(nickname);
    if (cleanNickname === null) {
      setErrorMessage('Enter a nickname (1–20 characters).');
      return;
    }
    const normalized = normalizeRoomCode(roomCode);
    if (!isValidRoomCode(normalized)) {
      setErrorMessage('Enter a valid 6-character room code.');
      return;
    }

    busyRef.current = true;
    setBusy('join');
    setErrorMessage(null);
    try {
      const result = await joinOnlineRoom({ code: normalized, nickname: cleanNickname });
      if (!result.ok) {
        setErrorMessage(result.message);
        return;
      }
      await saveRoomSession({
        version: 1,
        code: result.value.code,
        playerId: result.value.playerId,
        sessionToken: result.value.sessionToken,
        nickname: cleanNickname,
      });
      onEnterRoom(result.value.code);
    } catch {
      setErrorMessage('Could not join room. Please try again.');
    } finally {
      busyRef.current = false;
      setBusy(null);
    }
  }

  return (
    <View style={[styles.card, shadows.board]} testID="online-setup-card">
      <Text style={styles.sectionTitle}>Online Room</Text>

      <View style={styles.field}>
        <Text style={styles.label}>Nickname</Text>
        <TextInput
          style={styles.input}
          value={nickname}
          onChangeText={setNickname}
          placeholder="Your nickname"
          placeholderTextColor={colors.inkMuted}
          maxLength={MAX_NICKNAME_LENGTH}
          autoCapitalize="words"
          accessibilityLabel="Online nickname"
        />
      </View>

      {errorMessage !== null ? (
        <Text style={styles.errorText} testID="online-setup-error">
          {errorMessage}
        </Text>
      ) : null}

      <View style={styles.divider} />

      <Text style={styles.subTitle}>Create Room</Text>
      <View style={styles.segmented} role="radiogroup" accessibilityLabel="Online variant">
        {SUPPORTED_VARIANTS.map((variant) => {
          const selected = variantId === variant.id;
          return (
            <Pressable
              key={variant.id}
              role="radio"
              aria-label={`Online variant ${variant.name}`}
              aria-checked={selected}
              accessibilityState={{ checked: selected }}
              onPress={() => setVariantId(variant.id)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {variant.name}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.segmented} role="radiogroup" accessibilityLabel="Online pace">
        {PACING_MODES.map((mode) => {
          const selected = pacingMode === mode.id;
          return (
            <Pressable
              key={mode.id}
              role="radio"
              aria-label={`Online pace ${mode.label}`}
              aria-checked={selected}
              accessibilityState={{ checked: selected }}
              onPress={() => setPacingMode(mode.id)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {mode.label}
              </Text>
              <Text style={[styles.segmentDetail, selected && styles.segmentDetailSelected]}>
                {mode.detail}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.segmented} role="radiogroup" accessibilityLabel="Online players">
        {PLAYER_COUNTS.map((count) => {
          const selected = maxPlayers === count;
          return (
            <Pressable
              key={count}
              role="radio"
              aria-label={`Online ${count} players`}
              aria-checked={selected}
              accessibilityState={{ checked: selected }}
              onPress={() => setMaxPlayers(count)}
              style={({ pressed }) => [
                styles.segment,
                selected && styles.segmentSelected,
                pressed && styles.buttonPressed,
              ]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {count}P
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Pressable
        role="button"
        aria-label="Create Room"
        aria-disabled={busy !== null}
        disabled={busy !== null}
        onPress={() => void handleCreate()}
        style={({ pressed }) => [
          styles.createButton,
          busy !== null && styles.buttonDisabled,
          pressed && busy === null && styles.buttonPressed,
        ]}
      >
        <Text style={styles.primaryButtonText}>
          {busy === 'create' ? 'Creating...' : 'Create Room'}
        </Text>
      </Pressable>

      <View style={styles.divider} />

      <Text style={styles.subTitle}>Join Room</Text>
      <View style={styles.joinRow}>
        <TextInput
          style={[styles.input, styles.codeInput]}
          value={roomCode}
          onChangeText={(text) => setRoomCode(normalizeRoomCode(text).slice(0, ROOM_CODE_LENGTH))}
          placeholder="ABCD23"
          placeholderTextColor={colors.inkMuted}
          maxLength={12}
          autoCapitalize="characters"
          autoCorrect={false}
          accessibilityLabel="Room code"
        />
        <Pressable
          role="button"
          aria-label="Join Room"
          aria-disabled={busy !== null}
          disabled={busy !== null}
          onPress={() => void handleJoin()}
          style={({ pressed }) => [
            styles.joinButton,
            busy !== null && styles.buttonDisabled,
            pressed && busy === null && styles.buttonPressed,
          ]}
        >
          <Text style={styles.primaryButtonText}>{busy === 'join' ? 'Joining...' : 'Join'}</Text>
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
    borderColor: colors.tabletopEdge,
    padding: spacing.md,
    gap: spacing.sm + 2,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
  },
  subTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  field: {
    gap: spacing.xs,
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  input: {
    minHeight: 46,
    paddingHorizontal: spacing.sm + 4,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    backgroundColor: colors.hudSurface,
    fontSize: 15,
    fontWeight: '600',
    color: colors.ink,
  },
  codeInput: {
    flex: 1,
    letterSpacing: 1.6,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  divider: {
    height: 1,
    backgroundColor: colors.tabletopEdge,
    marginVertical: spacing.xs,
  },
  segmented: {
    flexDirection: 'row',
    backgroundColor: colors.hudSurface,
    borderRadius: radii.pill,
    padding: 4,
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    gap: 4,
  },
  segment: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentSelected: {
    backgroundColor: colors.ink,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  segmentTextSelected: {
    color: colors.white,
  },
  segmentDetail: {
    fontSize: 10,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  segmentDetailSelected: {
    color: colors.tabletop,
  },
  joinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  createButton: {
    minHeight: 50,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
    borderWidth: 1.5,
    borderColor: colors.blueDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  joinButton: {
    minHeight: 48,
    minWidth: 96,
    paddingHorizontal: spacing.md,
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
  errorText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.red,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
