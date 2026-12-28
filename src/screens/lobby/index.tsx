import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  type MatchState,
  type PlayerConfig,
  type PlayerKind,
  createMatch,
  getDefaultSeatColors,
} from '@/engine';
import { generateMatchSeed } from '@/state/match-controller';
import {
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from '@/storage/match-storage';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

type PlayerCount = 2 | 3 | 4;

interface SeatDraft {
  readonly name: string;
  readonly kind: PlayerKind;
}

const PLAYER_COUNTS: readonly PlayerCount[] = [2, 3, 4];

function defaultSeatName(index: number, kind: PlayerKind): string {
  return kind === 'cpu' ? `CPU ${index + 1}` : `Player ${index + 1}`;
}

function createInitialSeats(): SeatDraft[] {
  return [
    { name: 'Player 1', kind: 'human' },
    { name: 'CPU 2', kind: 'cpu' },
    { name: 'Player 3', kind: 'human' },
    { name: 'CPU 4', kind: 'cpu' },
  ];
}

let initialLaunchChecked = false;

export function resetLobbyAutoResumeForTests(): void {
  initialLaunchChecked = false;
}

export function LobbyScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ skipAutoResume?: string }>();
  const skipAutoResume = params.skipAutoResume === '1';

  const [checking, setChecking] = useState(true);
  const [savedMatch, setSavedMatch] = useState<MatchState | null>(null);
  const [playerCount, setPlayerCount] = useState<PlayerCount>(2);
  const [seats, setSeats] = useState<SeatDraft[]>(createInitialSeats);
  const [starting, setStarting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const startingRef = useRef(false);
  const routerRef = useRef(router);

  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  useEffect(() => {
    let active = true;
    loadMatchSnapshot()
      .then((saved) => {
        if (!active) {
          return;
        }
        const unfinished = saved !== null && saved.phase !== 'finished' ? saved : null;
        if (!initialLaunchChecked && !skipAutoResume && unfinished !== null) {
          initialLaunchChecked = true;
          routerRef.current.replace('/match');
          return;
        }
        initialLaunchChecked = true;
        setSavedMatch(unfinished);
        setChecking(false);
      })
      .catch(() => {
        if (active) {
          initialLaunchChecked = true;
          setSavedMatch(null);
          setChecking(false);
        }
      });

    return () => {
      active = false;
    };
  }, [skipAutoResume]);

  const seatColors = getDefaultSeatColors(playerCount);
  const activeSeats = seats.slice(0, playerCount);
  const humanCount = activeSeats.filter((seat) => seat.kind === 'human').length;

  function handleSelectCount(nextCount: PlayerCount) {
    setPlayerCount(nextCount);
    setSeats((prev) => {
      const next = [...prev];
      const hasHuman = next.slice(0, nextCount).some((seat) => seat.kind === 'human');
      if (!hasHuman) {
        next[0] = { name: defaultSeatName(0, 'human'), kind: 'human' };
      }
      return next;
    });
  }

  function handleNameChange(index: number, value: string) {
    setSeats((prev) =>
      prev.map((seat, seatIndex) => (seatIndex === index ? { ...seat, name: value } : seat))
    );
  }

  function handleToggleKind(index: number) {
    setSeats((prev) => {
      const current = prev[index];
      const nextKind: PlayerKind = current.kind === 'human' ? 'cpu' : 'human';
      if (nextKind === 'cpu') {
        const currentHumans = prev
          .slice(0, playerCount)
          .filter((seat) => seat.kind === 'human').length;
        if (currentHumans <= 1) {
          return prev;
        }
      }
      const trimmed = current.name.trim();
      const isDefaultName =
        trimmed.length === 0 ||
        trimmed === defaultSeatName(index, 'human') ||
        trimmed === defaultSeatName(index, 'cpu');
      const nextName = isDefaultName ? defaultSeatName(index, nextKind) : current.name;

      return prev.map((seat, seatIndex) =>
        seatIndex === index ? { name: nextName, kind: nextKind } : seat
      );
    });
  }

  async function handleDiscardSaved() {
    await clearMatchSnapshot().catch(() => {});
    setSavedMatch(null);
  }

  async function handleStartMatch() {
    if (startingRef.current) {
      return;
    }
    startingRef.current = true;
    setStarting(true);
    setErrorMessage(null);

    try {
      const players: PlayerConfig[] = seatColors.map((color, index) => {
        const seat = seats[index];
        const trimmed = seat.name.trim();
        return {
          id: `p${index + 1}`,
          name: trimmed.length > 0 ? trimmed : defaultSeatName(index, seat.kind),
          color,
          kind: seat.kind,
        };
      });
      const match = createMatch({
        seed: generateMatchSeed(),
        players,
      });
      await saveMatchSnapshot(match);
      router.replace('/match');
    } catch {
      startingRef.current = false;
      setStarting(false);
      setErrorMessage('Could not start match. Please try again.');
    }
  }

  if (checking) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.splash} testID="lobby-loading">
          <Text style={styles.splashTitle}>Ludo</Text>
        </View>
      </SafeAreaView>
    );
  }

  const savedActivePlayer =
    savedMatch !== null
      ? (savedMatch.players[savedMatch.currentPlayerIndex] ?? savedMatch.players[0])
      : null;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <View>
            <Text role="heading" style={styles.title}>
              Ludo
            </Text>
            <View style={styles.modePill}>
              <Text style={styles.modePillText}>Classic Ludo</Text>
            </View>
          </View>

          <Pressable
            role="button"
            aria-label="Open settings"
            onPress={() => router.push('/settings')}
            style={({ pressed }) => [styles.settingsButton, pressed && styles.buttonPressed]}
          >
            <Text style={styles.settingsButtonText}>Settings</Text>
          </Pressable>
        </View>

        {savedMatch !== null && savedActivePlayer !== null ? (
          <View style={[styles.card, shadows.board]} testID="resume-match-card">
            <View style={styles.resumeHeader}>
              <Text style={styles.sectionTitle}>Resume Match</Text>
              <Text style={styles.metaText}>Turns: {savedMatch.turnCount}</Text>
            </View>
            <View style={styles.resumeMeta}>
              <View style={styles.dotRow}>
                {savedMatch.players.map((player) => (
                  <View
                    key={player.id}
                    style={[
                      styles.seatDotSmall,
                      { backgroundColor: playerPalette[player.color].fill },
                    ]}
                  />
                ))}
              </View>
              <Text style={styles.resumeTurnText} numberOfLines={1}>
                Turn: {savedActivePlayer.name}
              </Text>
            </View>
            <View style={styles.resumeActions}>
              <Pressable
                role="button"
                aria-label="Resume match"
                onPress={() => router.replace('/match')}
                style={({ pressed }) => [
                  styles.resumeButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.resumeButtonText}>Resume</Text>
              </Pressable>
              <Pressable
                role="button"
                aria-label="Discard saved match"
                onPress={() => {
                  void handleDiscardSaved();
                }}
                style={({ pressed }) => [
                  styles.discardButton,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={styles.discardButtonText}>Discard</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        <View style={[styles.card, shadows.board]}>
          <Text style={styles.sectionTitle}>New Match</Text>

          <View style={styles.segmented} role="tablist">
            {PLAYER_COUNTS.map((count) => {
              const selected = playerCount === count;
              return (
                <Pressable
                  key={count}
                  role="button"
                  aria-label={`${count} players`}
                  aria-checked={selected}
                  accessibilityState={{ checked: selected }}
                  onPress={() => handleSelectCount(count)}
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

          <View style={styles.seatList}>
            {seatColors.map((color, index) => {
              const seat = seats[index];
              const palette = playerPalette[color];
              const isOnlyHuman = seat.kind === 'human' && humanCount <= 1;

              return (
                <View key={color} style={styles.seatRow} testID={`lobby-seat-${index}`}>
                  <View
                    style={[
                      styles.seatDot,
                      { backgroundColor: palette.fill, borderColor: palette.dark },
                    ]}
                  />
                  <TextInput
                    style={styles.nameInput}
                    value={seat.name}
                    onChangeText={(text) => handleNameChange(index, text)}
                    placeholder={defaultSeatName(index, seat.kind)}
                    placeholderTextColor={colors.inkMuted}
                    maxLength={20}
                    accessibilityLabel={`Player ${index + 1} name`}
                  />
                  <Pressable
                    role="button"
                    aria-label={`Set player ${index + 1} to ${seat.kind === 'human' ? 'CPU' : 'Human'}`}
                    aria-disabled={isOnlyHuman}
                    disabled={isOnlyHuman}
                    onPress={() => handleToggleKind(index)}
                    style={({ pressed }) => [
                      styles.kindToggle,
                      seat.kind === 'cpu' && styles.kindToggleCpu,
                      isOnlyHuman && styles.buttonDisabled,
                      pressed && !isOnlyHuman && styles.buttonPressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.kindToggleText,
                        seat.kind === 'cpu' && styles.kindToggleTextCpu,
                      ]}
                    >
                      {seat.kind === 'human' ? 'Human' : 'CPU'}
                    </Text>
                  </Pressable>
                </View>
              );
            })}
          </View>

          {humanCount <= 1 ? (
            <Text style={styles.hintText}>At least 1 human player is required</Text>
          ) : null}

          {errorMessage !== null ? (
            <Text style={styles.errorText}>{errorMessage}</Text>
          ) : null}

          <Pressable
            role="button"
            aria-label="Start Match"
            aria-disabled={starting}
            disabled={starting}
            onPress={() => {
              void handleStartMatch();
            }}
            style={({ pressed }) => [
              styles.startButton,
              starting && styles.buttonDisabled,
              pressed && !starting && styles.buttonPressed,
            ]}
          >
            <Text style={styles.startButtonText}>
              {starting ? 'Starting...' : 'Start Match'}
            </Text>
          </Pressable>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.tabletop,
  },
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splashTitle: {
    fontSize: 36,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.8,
  },
  content: {
    padding: spacing.md,
    gap: spacing.md,
    paddingBottom: spacing.xl,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  title: {
    fontSize: 34,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.8,
  },
  modePill: {
    marginTop: spacing.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
  },
  modePillText: {
    fontSize: 12,
    fontWeight: '700',
    color: colors.inkMuted,
  },
  settingsButton: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsButtonText: {
    fontSize: 14,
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
    gap: spacing.sm + 4,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    color: colors.ink,
  },
  resumeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  metaText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
    fontVariant: ['tabular-nums'],
  },
  resumeMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  dotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  seatDotSmall: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  resumeTurnText: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: colors.ink,
  },
  resumeActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  resumeButton: {
    flex: 1,
    minHeight: 46,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.greenDark,
    borderBottomWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resumeButtonText: {
    fontSize: 15,
    fontWeight: '800',
    color: colors.white,
  },
  discardButton: {
    minHeight: 46,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  discardButtonText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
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
  seatList: {
    gap: spacing.sm,
  },
  seatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  seatDot: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    flexShrink: 0,
  },
  nameInput: {
    flex: 1,
    minHeight: 44,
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
  kindToggle: {
    minWidth: 74,
    minHeight: 44,
    paddingHorizontal: spacing.sm + 2,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  kindToggleCpu: {
    backgroundColor: colors.hudSurface,
    borderColor: colors.inkMuted,
  },
  kindToggleText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.ink,
  },
  kindToggleTextCpu: {
    color: colors.inkMuted,
  },
  hintText: {
    fontSize: 12,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  errorText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.red,
  },
  startButton: {
    minHeight: 52,
    borderRadius: radii.pill,
    backgroundColor: colors.red,
    borderWidth: 1.5,
    borderColor: colors.redDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
  },
  startButtonText: {
    fontSize: 17,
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
