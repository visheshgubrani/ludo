import { StyleSheet, Text, View } from 'react-native';

import { colors, spacing } from '@/theme/tokens';

export function HomeScreen() {
  return (
    <View style={styles.container}>
      <Text style={styles.title}>Ludo</Text>
      <Text style={styles.subtitle}>Classic tabletop scaffold</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.tabletop,
    padding: spacing.lg,
  },
  title: {
    fontSize: 36,
    fontWeight: '800',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: spacing.sm,
    fontSize: 16,
    color: colors.inkMuted,
  },
});
