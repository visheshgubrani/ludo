import { useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useSettings } from '@/state/settings-context';
import type { CpuSpeed } from '@/storage/settings-storage';
import { colors, radii, spacing } from '@/theme/tokens';

const SPEED_OPTIONS: readonly { readonly value: CpuSpeed; readonly label: string }[] = [
  { value: 'normal', label: 'Normal' },
  { value: 'fast', label: 'Fast' },
];

export function SettingsScreen() {
  const router = useRouter();
  const { settings, updateSettings } = useSettings();

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Text role="heading" style={styles.title}>
          Settings
        </Text>
        <Pressable
          role="button"
          aria-label="Done"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.doneButton, pressed && styles.buttonPressed]}
        >
          <Text style={styles.doneText}>Done</Text>
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.group}>
          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.label}>Sound Effects</Text>
              <Text style={styles.description}>Dice roll, hop, capture, and finish cues</Text>
            </View>
            <Switch
              accessibilityLabel="Sound effects"
              value={settings.soundEnabled}
              onValueChange={(value) => updateSettings({ soundEnabled: value })}
              trackColor={{ false: colors.tabletopEdge, true: colors.green }}
              thumbColor={colors.white}
            />
          </View>

          <View style={styles.divider} />

          <View style={styles.row}>
            <View style={styles.rowText}>
              <Text style={styles.label}>Haptic Feedback</Text>
              <Text style={styles.description}>Subtle taps for rolls, moves, and captures</Text>
            </View>
            <Switch
              accessibilityLabel="Haptic feedback"
              value={settings.hapticsEnabled}
              onValueChange={(value) => updateSettings({ hapticsEnabled: value })}
              trackColor={{ false: colors.tabletopEdge, true: colors.green }}
              thumbColor={colors.white}
            />
          </View>
        </View>

        <View style={styles.group}>
          <View style={styles.speedBlock}>
            <View style={styles.rowText}>
              <Text style={styles.label}>CPU Speed</Text>
              <Text style={styles.description}>Pace of automated bot rolls and moves</Text>
            </View>
            <View style={styles.segmented} role="radiogroup" accessibilityLabel="CPU speed">
              {SPEED_OPTIONS.map((option) => {
                const selected = settings.cpuSpeed === option.value;
                return (
                  <Pressable
                    key={option.value}
                    role="radio"
                    aria-label={`${option.label} CPU speed`}
                    aria-checked={selected}
                    accessibilityState={{ checked: selected }}
                    onPress={() => updateSettings({ cpuSpeed: option.value })}
                    style={({ pressed }) => [
                      styles.segment,
                      selected && styles.segmentSelected,
                      pressed && styles.buttonPressed,
                    ]}
                  >
                    <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    borderBottomWidth: 1,
    borderBottomColor: colors.tabletopEdge,
  },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.4,
  },
  doneButton: {
    minHeight: 44,
    paddingHorizontal: spacing.md,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: colors.boardFrameDark,
    backgroundColor: colors.boardSurface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneText: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.ink,
  },
  content: {
    padding: spacing.md,
    gap: spacing.md,
  },
  group: {
    backgroundColor: colors.boardSurface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: colors.tabletopEdge,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    minHeight: 68,
  },
  speedBlock: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
    gap: spacing.sm + 4,
  },
  rowText: {
    flex: 1,
    gap: 2,
  },
  label: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  description: {
    fontSize: 13,
    fontWeight: '500',
    color: colors.inkMuted,
  },
  divider: {
    height: 1,
    backgroundColor: colors.tabletopEdge,
    marginHorizontal: spacing.md,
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
  buttonPressed: {
    transform: [{ scale: 0.97 }],
    opacity: 0.92,
  },
});
