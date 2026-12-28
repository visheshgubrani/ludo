import AsyncStorage from '@react-native-async-storage/async-storage';

import { type MatchState, isMatchState } from '@/engine';

export const MATCH_STORAGE_KEY = 'ludo:active-match:v1';

let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite(operation: () => Promise<void>): Promise<void> {
  const task = writeQueue.then(operation);
  writeQueue = task.catch(() => {});
  return task;
}

export function saveMatchSnapshot(state: MatchState): Promise<void> {
  const payload = JSON.stringify(state);
  return enqueueWrite(() => AsyncStorage.setItem(MATCH_STORAGE_KEY, payload));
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

export function clearMatchSnapshot(): Promise<void> {
  return enqueueWrite(() => AsyncStorage.removeItem(MATCH_STORAGE_KEY));
}
