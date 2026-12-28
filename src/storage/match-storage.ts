import AsyncStorage from '@react-native-async-storage/async-storage';

import { type MatchState, isMatchState } from '@/engine/match';

export const MATCH_STORAGE_KEY = 'ludo:active-match:v1';

export async function saveMatchSnapshot(state: MatchState): Promise<void> {
  await AsyncStorage.setItem(MATCH_STORAGE_KEY, JSON.stringify(state));
}

export async function loadMatchSnapshot(): Promise<MatchState | null> {
  const raw = await AsyncStorage.getItem(MATCH_STORAGE_KEY);
  if (raw === null) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return isMatchState(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export async function clearMatchSnapshot(): Promise<void> {
  await AsyncStorage.removeItem(MATCH_STORAGE_KEY);
}
