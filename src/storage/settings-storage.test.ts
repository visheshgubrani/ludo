import AsyncStorage from '@react-native-async-storage/async-storage';

import {
  DEFAULT_USER_SETTINGS,
  SETTINGS_STORAGE_KEY,
  isUserSettings,
  loadUserSettings,
  saveUserSettings,
  type UserSettings,
} from './settings-storage';

describe('settings-storage', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('returns default settings when nothing is stored', async () => {
    expect(await loadUserSettings()).toEqual(DEFAULT_USER_SETTINGS);
  });

  it('round-trips valid user settings', async () => {
    const custom: UserSettings = {
      version: 1,
      soundEnabled: false,
      hapticsEnabled: false,
      cpuSpeed: 'fast',
    };
    await saveUserSettings(custom);
    expect(await loadUserSettings()).toEqual(custom);
  });

  it('falls back to defaults on corrupted JSON, wrong version, or invalid fields', async () => {
    const invalidPayloads = [
      '{not-json',
      'null',
      '[]',
      JSON.stringify({ version: 2, soundEnabled: true, hapticsEnabled: true, cpuSpeed: 'normal' }),
      JSON.stringify({ version: 1, soundEnabled: 'yes', hapticsEnabled: true, cpuSpeed: 'normal' }),
      JSON.stringify({ version: 1, soundEnabled: true, hapticsEnabled: 1, cpuSpeed: 'normal' }),
      JSON.stringify({ version: 1, soundEnabled: true, hapticsEnabled: true, cpuSpeed: 'turbo' }),
      JSON.stringify({ version: 1, soundEnabled: true }),
    ];

    for (const payload of invalidPayloads) {
      await AsyncStorage.setItem(SETTINGS_STORAGE_KEY, payload);
      expect(await loadUserSettings()).toEqual(DEFAULT_USER_SETTINGS);
    }
  });

  it('falls back to defaults when AsyncStorage throws on read', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('disk error'));
    expect(await loadUserSettings()).toEqual(DEFAULT_USER_SETTINGS);
  });

  it('validates UserSettings shape with isUserSettings', () => {
    expect(isUserSettings(DEFAULT_USER_SETTINGS)).toBe(true);
    expect(
      isUserSettings({ version: 1, soundEnabled: false, hapticsEnabled: true, cpuSpeed: 'fast' })
    ).toBe(true);
    expect(isUserSettings(null)).toBe(false);
    expect(
      isUserSettings({ version: 1, soundEnabled: true, hapticsEnabled: true, cpuSpeed: 'slow' })
    ).toBe(false);
  });
});
