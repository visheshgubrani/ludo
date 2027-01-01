import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import {
  type MatchState,
  type PacingMode,
  type PlayerConfig,
  type PlayerKind,
  createMatch,
  getDefaultSeatColors,
  getVariantMeta,
} from '@/engine';
import { generateMatchSeed } from '@/state/match-controller';
import {
  clearMatchSnapshot,
  loadMatchSnapshot,
  saveMatchSnapshot,
} from '@/storage/match-storage';
import {
  type StoredRoomSession,
  clearRoomSession,
  loadRoomSession,
} from '@/storage/room-session-storage';
import { colors, radii, spacing } from '@/theme/tokens';

import {
  LocalSetupCard,
  type PlayerCount,
  type SeatDraft,
  defaultSeatName,
} from './LocalSetupCard';
import { OnlineSetupCard } from './OnlineSetupCard';
import { RejoinRoomCard } from './RejoinRoomCard';
import { ResumeMatchCard } from './ResumeMatchCard';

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
  const [savedRoom, setSavedRoom] = useState<StoredRoomSession | null>(null);
  const [savedMatch, setSavedMatch] = useState<MatchState | null>(null);
  const [mode, setMode] = useState<'local' | 'online'>('local');
  const [playerCount, setPlayerCount] = useState<PlayerCount>(2);
  const [variantId, setVariantId] = useState<string>('classic');
  const [pacingMode, setPacingMode] = useState<PacingMode>('balanced');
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
    Promise.all([loadRoomSession().catch(() => null), loadMatchSnapshot().catch(() => null)])
      .then(([roomSession, saved]) => {
        if (!active) return;
        const unfinished = saved !== null && saved.phase !== 'finished' ? saved : null;
        if (!initialLaunchChecked && !skipAutoResume) {
          if (roomSession !== null) {
            initialLaunchChecked = true;
            routerRef.current.replace({
              pathname: '/room/[code]' as '/match',
              params: { code: roomSession.code },
            } as Parameters<typeof routerRef.current.replace>[0]);
            return;
          }
          if (unfinished !== null) {
            initialLaunchChecked = true;
            routerRef.current.replace('/match');
            return;
          }
        }
        initialLaunchChecked = true;
        setSavedRoom(roomSession);
        setSavedMatch(unfinished);
        setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [skipAutoResume]);

  const seatColors = getDefaultSeatColors(playerCount);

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
    try {
      await clearMatchSnapshot();
      setSavedMatch(null);
    } catch {
      // Keep the Resume card visible so a failed clear cannot hide a saved match.
    }
  }

  async function handleDismissRoom() {
    try {
      await clearRoomSession();
      setSavedRoom(null);
    } catch {
      // Keep the Rejoin card visible so a failed clear cannot hide a saved session.
    }
  }

  function handleEnterRoom(code: string) {
    router.replace({
      pathname: '/room/[code]' as '/match',
      params: { code },
    } as Parameters<typeof router.replace>[0]);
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
        variantId,
        pacingMode,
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

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <View>
            <Text role="heading" style={styles.title}>Ludo</Text>
            <View style={styles.modePill}>
              <Text style={styles.modePillText}>
                {mode === 'online'
                  ? 'Tabletop Ludo'
                  : (getVariantMeta(variantId)?.name ?? 'Classic Ludo')}
              </Text>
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
        {savedRoom !== null ? (
          <RejoinRoomCard
            session={savedRoom}
            onRejoin={() => handleEnterRoom(savedRoom.code)}
            onDismiss={() => void handleDismissRoom()}
          />
        ) : null}
        {savedMatch !== null ? (
          <ResumeMatchCard
            match={savedMatch}
            onResume={() => router.replace('/match')}
            onDiscard={() => void handleDiscardSaved()}
          />
        ) : null}
        <View style={styles.modeSwitch} role="radiogroup" accessibilityLabel="Game mode">
          {(['local', 'online'] as const).map((option) => {
            const selected = mode === option;
            return (
              <Pressable
                key={option}
                role="radio"
                aria-label={option === 'local' ? 'Local mode' : 'Online mode'}
                aria-checked={selected}
                accessibilityState={{ checked: selected }}
                onPress={() => setMode(option)}
                style={({ pressed }) => [
                  styles.modeOption,
                  selected && styles.modeOptionSelected,
                  pressed && styles.buttonPressed,
                ]}
              >
                <Text style={[styles.modeOptionText, selected && styles.modeOptionTextSelected]}>
                  {option === 'local' ? 'Local' : 'Online'}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {mode === 'local' ? (
          <LocalSetupCard
            playerCount={playerCount}
            variantId={variantId}
            pacingMode={pacingMode}
            seats={seats}
            starting={starting}
            errorMessage={errorMessage}
            onSelectCount={handleSelectCount}
            onSelectVariant={setVariantId}
            onSelectPacingMode={setPacingMode}
            onNameChange={handleNameChange}
            onToggleKind={handleToggleKind}
            onStartMatch={() => void handleStartMatch()}
          />
        ) : (
          <OnlineSetupCard onEnterRoom={handleEnterRoom} />
        )}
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
  modeSwitch: {
    flexDirection: 'row',
    backgroundColor: colors.hudSurface,
    borderRadius: radii.pill,
    padding: 4,
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    gap: 4,
  },
  modeOption: {
    flex: 1,
    minHeight: 44,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeOptionSelected: {
    backgroundColor: colors.ink,
  },
  modeOptionText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.ink,
  },
  modeOptionTextSelected: {
    color: colors.white,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
});
