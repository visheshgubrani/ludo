import { useLocalSearchParams } from 'expo-router';

import { normalizeRoomCode } from '@/protocol';
import { RoomScreen } from '@/screens/room';

export default function RoomRoute() {
  const params = useLocalSearchParams<{ code?: string | string[] }>();
  const rawCode = Array.isArray(params.code) ? (params.code[0] ?? '') : (params.code ?? '');
  return <RoomScreen code={normalizeRoomCode(rawCode)} />;
}
