import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';

import { SettingsProvider } from '@/state/settings-context';
import { colors } from '@/theme/tokens';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SettingsProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: colors.tabletop },
          }}
        >
          <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
        </Stack>
      </SettingsProvider>
    </GestureHandlerRootView>
  );
}
