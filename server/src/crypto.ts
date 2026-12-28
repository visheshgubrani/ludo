import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from '../../src/protocol';

const HEX_BYTES = /^[0-9a-f]{64}$/;
const textEncoder = new TextEncoder();

function bytesToHex(bytes: Uint8Array): string {
  let hex = '';
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}

function hexToBytes(hex: string): Uint8Array | null {
  if (!HEX_BYTES.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

/** Generates an unbiased 6-character code from the 32-character room alphabet. */
export function generateRoomCode(): string {
  const random = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(random);
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    code += ROOM_CODE_ALPHABET[random[i] & 31];
  }
  return code;
}

export function generateSessionToken(): string {
  const random = new Uint8Array(32);
  crypto.getRandomValues(random);
  return bytesToHex(random);
}

export function generatePlayerId(): string {
  return crypto.randomUUID();
}

export function generateUint32Seed(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', textEncoder.encode(value));
  return bytesToHex(new Uint8Array(digest));
}

export async function verifyTokenHash(token: string, expectedHashHex: string): Promise<boolean> {
  const expectedBytes = hexToBytes(expectedHashHex);
  const actualDigest = new Uint8Array(
    await crypto.subtle.digest('SHA-256', textEncoder.encode(token))
  );
  if (expectedBytes === null) {
    // Compare fixed-length digest against itself to avoid leaking malformed hash timing.
    return !crypto.subtle.timingSafeEqual(actualDigest, actualDigest);
  }
  return crypto.subtle.timingSafeEqual(actualDigest, expectedBytes);
}
