import AsyncStorage from '@react-native-async-storage/async-storage';

export const SETTINGS_STORAGE_KEY = 'ludo:settings:v1';

export type CpuSpeed = 'normal' | 'fast';

export interface UserSettings {
  readonly version: 1;
  readonly soundEnabled: boolean;
  readonly hapticsEnabled: boolean;
  readonly cpuSpeed: CpuSpeed;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  version: 1,
  soundEnabled: true,
  hapticsEnabled: true,
  cpuSpeed: 'normal',
};

let writeQueue: Promise<void> = Promise.resolve();

export function isUserSettings(value: unknown): value is UserSettings {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === 1 &&
    typeof candidate.soundEnabled === 'boolean' &&
    typeof candidate.hapticsEnabled === 'boolean' &&
    (candidate.cpuSpeed === 'normal' || candidate.cpuSpeed === 'fast')
  );
}

export async function loadUserSettings(): Promise<UserSettings> {
  try {
    const raw = await AsyncStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw === null) {
      return DEFAULT_USER_SETTINGS;
    }
    const parsed: unknown = JSON.parse(raw);
    return isUserSettings(parsed) ? parsed : DEFAULT_USER_SETTINGS;
  } catch {
    return DEFAULT_USER_SETTINGS;
  }
}

export function saveUserSettings(settings: UserSettings): Promise<void> {
  const payload = JSON.stringify(settings);
  const task = writeQueue.then(() => AsyncStorage.setItem(SETTINGS_STORAGE_KEY, payload));
  writeQueue = task.catch(() => {});
  return task;
}
