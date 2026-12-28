import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';

import {
  type PendingPrompt,
  type PlayerState,
  type TruthOrDarePlayerOutcome,
  parseTruthOrDarePayload,
} from '@/engine';
import { PROMPT_TIMEOUT_MS } from '@/protocol';
import { colors, playerPalette, radii, shadows, spacing } from '@/theme/tokens';

export interface ChallengePromptModalProps {
  readonly visible: boolean;
  readonly prompt: PendingPrompt | null;
  readonly players: readonly PlayerState[];
  readonly canAct: boolean;
  readonly submitting?: boolean;
  readonly deadlineMs?: number | null;
  readonly errorMessage?: string | null;
  readonly onResolve: (outcome: TruthOrDarePlayerOutcome) => void;
}

const MAX_TIMEOUT_SECONDS = Math.ceil(PROMPT_TIMEOUT_MS / 1000);

function computeRemainingSeconds(deadlineMs: number | null | undefined, nowMs: number): number | null {
  if (deadlineMs === null || deadlineMs === undefined || !Number.isFinite(deadlineMs)) {
    return null;
  }
  const raw = Math.ceil((deadlineMs - nowMs) / 1000);
  return Math.max(0, Math.min(MAX_TIMEOUT_SECONDS, raw));
}

export function formatPromptOutcomeStatus(actorName: string, outcome: string): string {
  if (outcome === 'truth_done') return `${actorName} completed a Truth! Bonus roll`;
  if (outcome === 'dare_done') return `${actorName} completed a Dare! Bonus roll`;
  if (outcome === 'timed_out') return `${actorName} timed out! Bonus roll`;
  if (outcome === 'auto_skipped') return `${actorName} auto-skipped! Bonus roll`;
  return `${actorName} skipped! Bonus roll`;
}

export function ChallengePromptModal(props: ChallengePromptModalProps) {
  if (!props.prompt || !props.visible) {
    return null;
  }
  return <ChallengePromptModalContent key={props.prompt.id} {...props} prompt={props.prompt} />;
}

function ChallengePromptModalContent({
  visible,
  prompt,
  players,
  canAct,
  submitting = false,
  deadlineMs = null,
  errorMessage = null,
  onResolve,
}: Omit<ChallengePromptModalProps, 'prompt'> & { readonly prompt: PendingPrompt }) {
  const reducedMotion = useReducedMotion();
  const [choice, setChoice] = useState<'truth' | 'dare' | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!visible || deadlineMs === null || deadlineMs === undefined) {
      return;
    }
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }, [visible, deadlineMs]);

  const actor = players.find((player) => player.id === prompt.actorPlayerId) ?? players[0];
  const attacker = prompt.targetPlayerId
    ? players.find((player) => player.id === prompt.targetPlayerId)
    : null;
  const actorPalette = actor ? playerPalette[actor.color] : playerPalette.red;
  const payload = parseTruthOrDarePayload(prompt.payload);
  const secondsLeft = computeRemainingSeconds(deadlineMs, nowMs);

  const revealedText =
    payload === null
      ? null
      : choice === 'truth'
        ? payload.truthText
        : choice === 'dare'
          ? payload.dareText
          : null;

  return (
    <Modal
      testID="challenge-prompt-overlay"
      visible={visible}
      transparent
      animationType={reducedMotion ? 'none' : 'fade'}
      onRequestClose={() => {}}
    >
      <View style={styles.backdrop} testID="challenge-prompt-modal">
        <View style={[styles.card, shadows.board]}>
          <ScrollView
            bounces={false}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={false}
          >
            <View
              style={[
                styles.banner,
                { backgroundColor: actorPalette.soft, borderColor: actorPalette.fill },
              ]}
            >
              <View style={styles.bannerTopRow}>
                <View style={[styles.actorDot, { backgroundColor: actorPalette.fill }]} />
                {secondsLeft !== null ? (
                  <View style={styles.timerPill} testID="challenge-timer-pill">
                    <Text style={styles.timerPillText}>{secondsLeft}s left</Text>
                  </View>
                ) : null}
              </View>
              <Text role="heading" style={styles.title}>
                {canAct
                  ? `${actor?.name ?? 'Player'}'s Challenge`
                  : `Waiting for ${actor?.name ?? 'player'}…`}
              </Text>
              {attacker ? (
                <Text style={styles.subtitle}>Captured by {attacker.name}</Text>
              ) : null}
            </View>

            {payload === null ? (
              <View style={styles.cardBox}>
                <Text style={styles.cardText}>Challenge card unavailable. Continue playing.</Text>
                {canAct ? (
                  <Pressable
                    role="button"
                    aria-label="Skip challenge"
                    disabled={submitting}
                    onPress={() => onResolve('skipped')}
                    style={({ pressed }) => [
                      styles.secondaryButton,
                      submitting && styles.buttonDisabled,
                      pressed && !submitting && styles.buttonPressed,
                    ]}
                  >
                    <Text style={styles.secondaryButtonText}>Continue</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : !canAct ? (
              <View style={styles.waitingBox} testID="challenge-spectator-view">
                <Text style={styles.waitingText}>
                  {actor?.name ?? 'Player'} is completing a Truth or Dare…
                </Text>
                <Text style={styles.waitingMeta}>
                  The match will resume once they finish or skip.
                </Text>
              </View>
            ) : choice === null ? (
              <View style={styles.choiceStack} testID="challenge-choice-view">
                <Text style={styles.promptLead}>Pick your challenge:</Text>
                {errorMessage !== null ? (
                  <Text style={styles.errorText} testID="challenge-error">
                    {errorMessage}
                  </Text>
                ) : null}
                <Pressable
                  role="button"
                  aria-label="Choose Truth"
                  disabled={submitting}
                  onPress={() => setChoice('truth')}
                  style={({ pressed }) => [
                    styles.truthButton,
                    submitting && styles.buttonDisabled,
                    pressed && !submitting && styles.buttonPressed,
                  ]}
                >
                  <Text style={styles.choiceButtonText}>Truth</Text>
                </Pressable>
                <Pressable
                  role="button"
                  aria-label="Choose Dare"
                  disabled={submitting}
                  onPress={() => setChoice('dare')}
                  style={({ pressed }) => [
                    styles.dareButton,
                    submitting && styles.buttonDisabled,
                    pressed && !submitting && styles.buttonPressed,
                  ]}
                >
                  <Text style={styles.choiceButtonText}>Dare</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.revealStack} testID="challenge-reveal-view">
                <View
                  style={[
                    styles.typeBadge,
                    choice === 'truth' ? styles.truthBadge : styles.dareBadge,
                  ]}
                >
                  <Text style={styles.typeBadgeText}>
                    {choice === 'truth' ? 'TRUTH' : 'DARE'}
                  </Text>
                </View>

                <View style={styles.cardBox}>
                  <Text style={styles.cardText} testID="challenge-card-text">
                    {revealedText}
                  </Text>
                </View>

                {errorMessage !== null ? (
                  <Text style={styles.errorText} testID="challenge-error">
                    {errorMessage}
                  </Text>
                ) : null}

                <Pressable
                  role="button"
                  aria-label="Done"
                  aria-disabled={submitting}
                  disabled={submitting}
                  onPress={() => onResolve(choice === 'truth' ? 'truth_done' : 'dare_done')}
                  style={({ pressed }) => [
                    styles.doneButton,
                    submitting && styles.buttonDisabled,
                    pressed && !submitting && styles.buttonPressed,
                  ]}
                >
                  <Text style={styles.doneButtonText}>
                    {submitting ? 'Sending…' : 'Done'}
                  </Text>
                </Pressable>

                <Pressable
                  role="button"
                  aria-label="Skip"
                  aria-disabled={submitting}
                  disabled={submitting}
                  onPress={() => onResolve('skipped')}
                  style={({ pressed }) => [
                    styles.secondaryButton,
                    submitting && styles.buttonDisabled,
                    pressed && !submitting && styles.buttonPressed,
                  ]}
                >
                  <Text style={styles.secondaryButtonText}>Skip</Text>
                </Pressable>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(42, 33, 24, 0.58)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    maxHeight: '85%',
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.boardFrameDark,
    overflow: 'hidden',
  },
  scrollContent: {
    padding: spacing.md + 4,
    gap: spacing.md,
  },
  banner: {
    alignItems: 'center',
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 2,
    gap: spacing.xs,
  },
  bannerTopRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  actorDot: {
    width: 16,
    height: 16,
    borderRadius: 8,
  },
  timerPill: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: colors.ink,
  },
  timerPillText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.white,
    fontVariant: ['tabular-nums'],
  },
  title: {
    fontSize: 22,
    fontWeight: '800',
    color: colors.ink,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.inkMuted,
  },
  choiceStack: {
    gap: spacing.sm + 2,
  },
  promptLead: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  truthButton: {
    minHeight: 52,
    borderRadius: radii.pill,
    backgroundColor: colors.blue,
    borderWidth: 1.5,
    borderColor: colors.blueDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dareButton: {
    minHeight: 52,
    borderRadius: radii.pill,
    backgroundColor: colors.red,
    borderWidth: 1.5,
    borderColor: colors.redDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  choiceButtonText: {
    fontSize: 17,
    fontWeight: '800',
    color: colors.white,
  },
  revealStack: {
    gap: spacing.sm + 2,
  },
  typeBadge: {
    alignSelf: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  truthBadge: {
    backgroundColor: colors.blue,
  },
  dareBadge: {
    backgroundColor: colors.red,
  },
  typeBadgeText: {
    fontSize: 12,
    fontWeight: '800',
    color: colors.white,
    letterSpacing: 1,
  },
  cardBox: {
    backgroundColor: colors.hudSurface,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    padding: spacing.md,
    gap: spacing.sm,
  },
  cardText: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
    lineHeight: 24,
  },
  waitingBox: {
    backgroundColor: colors.hudSurface,
    borderRadius: radii.md,
    borderCurve: 'continuous',
    borderWidth: 1.5,
    borderColor: colors.tabletopEdge,
    padding: spacing.md,
    gap: spacing.xs,
    alignItems: 'center',
  },
  waitingText: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
    textAlign: 'center',
  },
  waitingMeta: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.inkMuted,
    textAlign: 'center',
  },
  errorText: {
    fontSize: 13,
    fontWeight: '700',
    color: colors.red,
    textAlign: 'center',
  },
  doneButton: {
    minHeight: 50,
    borderRadius: radii.pill,
    backgroundColor: colors.green,
    borderWidth: 1.5,
    borderColor: colors.greenDark,
    borderBottomWidth: 3.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneButtonText: {
    fontSize: 16,
    fontWeight: '800',
    color: colors.white,
  },
  secondaryButton: {
    minHeight: 46,
    borderRadius: radii.pill,
    backgroundColor: colors.hudSurface,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
});
