import AsyncStorage from '@react-native-async-storage/async-storage';
import { act, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import {
  SETTINGS_STORAGE_KEY,
  loadUserSettings,
  type UserSettings,
} from '@/storage/settings-storage';

import { SettingsProvider, useSettings } from './settings-context';

function Probe({ onReady }: { readonly onReady: (update: ReturnType<typeof useSettings>['updateSettings']) => void }) {
  const { settings, hydrated, updateSettings } = useSettings();
  onReady(updateSettings);
  return (
    <>
      <Text testID="sound">{String(settings.soundEnabled)}</Text>
      <Text testID="hydrated">{String(hydrated)}</Text>
    </>
  );
}

describe('SettingsProvider', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not overwrite an updateSettings change with an earlier pending hydration read', async () => {
    const stale: UserSettings = {
      version: 1,
      soundEnabled: true,
      hapticsEnabled: true,
      cpuSpeed: 'normal',
    };
    let resolveGetItem: ((value: string | null) => void) | undefined;
    jest.spyOn(AsyncStorage, 'getItem').mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveGetItem = resolve;
        })
    );

    let update!: ReturnType<typeof useSettings>['updateSettings'];
    await render(
      <SettingsProvider>
        <Probe
          onReady={(fn) => {
            update = fn;
          }}
        />
      </SettingsProvider>
    );

    await act(async () => {
      update({ soundEnabled: false });
    });
    expect(screen.getByTestId('sound')).toHaveTextContent('false');

    await act(async () => {
      resolveGetItem?.(JSON.stringify(stale));
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByTestId('hydrated')).toHaveTextContent('true');
    expect(screen.getByTestId('sound')).toHaveTextContent('false');
    expect(await loadUserSettings()).toEqual({
      ...stale,
      soundEnabled: false,
    });
    expect(await AsyncStorage.getItem(SETTINGS_STORAGE_KEY)).toBe(
      JSON.stringify({ ...stale, soundEnabled: false })
    );
  });
});
