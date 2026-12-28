import AsyncStorage from '@react-native-async-storage/async-storage';

import { isValidRoomCode, sanitizeNickname } from '@/protocol';

export const ROOM_SESSION_STORAGE_KEY = 'ludo:active-room:v1';

export interface StoredRoomSession {
  readonly version: 1;
  readonly code: string;
  readonly playerId: string;
  readonly sessionToken: string;
  readonly nickname: string;
}

let writeQueue: Promise<void> = Promise.resolve();

function enqueueWrite(operation: () => Promise<void>): Promise<void> {
  const task = writeQueue.then(operation);
  writeQueue = task.catch(() => {});
  return task;
}

export function isStoredRoomSession(value: unknown): value is StoredRoomSession {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.version === 1 &&
    typeof candidate.code === 'string' &&
    isValidRoomCode(candidate.code) &&
    typeof candidate.playerId === 'string' &&
    candidate.playerId.trim().length > 0 &&
    typeof candidate.sessionToken === 'string' &&
    candidate.sessionToken.trim().length > 0 &&
    typeof candidate.nickname === 'string' &&
    sanitizeNickname(candidate.nickname) === candidate.nickname
  );
}

export function saveRoomSession(session: StoredRoomSession): Promise<void> {
  const payload = JSON.stringify(session);
  return enqueueWrite(() => AsyncStorage.setItem(ROOM_SESSION_STORAGE_KEY, payload));
}

export async function loadRoomSession(): Promise<StoredRoomSession | null> {
  try {
    const raw = await AsyncStorage.getItem(ROOM_SESSION_STORAGE_KEY);
    if (raw === null) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    return isStoredRoomSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clearRoomSession(): Promise<void> {
  return enqueueWrite(() => AsyncStorage.removeItem(ROOM_SESSION_STORAGE_KEY));
}
