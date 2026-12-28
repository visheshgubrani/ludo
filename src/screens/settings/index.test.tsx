import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen, userEvent } from '@testing-library/react-native';

import { SettingsProvider } from '@/state/settings-context';
import { loadUserSettings, saveUserSettings } from '@/storage/settings-storage';

import { SettingsScreen } from './index';

const mockBack = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: mockBack }),
}));

describe('SettingsScreen', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockBack.mockClear();
  });

  it('loads persisted settings, persists live changes, and dismisses on Done', async () => {
    await saveUserSettings({
      version: 1,
      soundEnabled: true,
      hapticsEnabled: false,
      cpuSpeed: 'normal',
    });

    const user = userEvent.setup();
    await render(
      <SettingsProvider>
        <SettingsScreen />
      </SettingsProvider>
    );

    const soundSwitch = screen.getByLabelText('Sound effects');
    const hapticsSwitch = screen.getByLabelText('Haptic feedback');

    expect(soundSwitch.props.value).toBe(true);
    // Wait for provider hydration to reflect persisted false haptics value
    expect(await screen.findByLabelText('Haptic feedback')).toHaveProp('value', false);

    await fireEvent(soundSwitch, 'valueChange', false);
    await fireEvent(hapticsSwitch, 'valueChange', true);
    await user.press(screen.getByRole('button', { name: 'Fast CPU speed' }));

    expect(await loadUserSettings()).toEqual({
      version: 1,
      soundEnabled: false,
      hapticsEnabled: true,
      cpuSpeed: 'fast',
    });

    await user.press(screen.getByRole('button', { name: 'Done' }));
    expect(mockBack).toHaveBeenCalledTimes(1);
  });
});
