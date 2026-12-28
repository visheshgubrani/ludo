import { env } from 'cloudflare:workers';
import { SELF } from 'cloudflare:test';
import { describe, expect, it, vi } from 'vitest';
import { MAX_HTTP_BODY_BYTES, isValidRoomCode, type CreateRoomResponse, type JoinRoomResponse } from '../../src/protocol';

describe('HTTP room routes', () => {
  it('creates a room, returns a 6-char code and sessionToken, and logs without leaking tokens', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    try {
      const response = await SELF.fetch('https://example.com/rooms', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname: '  Host  ', maxPlayers: 3 }),
      });

      expect(response.status).toBe(201);
      const body = (await response.json()) as CreateRoomResponse;
      expect(isValidRoomCode(body.code)).toBe(true);
      expect(body.sessionToken).toMatch(/^[0-9a-f]{64}$/);
      expect(body.room.hostPlayerId).toBe(body.playerId);
      expect(body.room.maxPlayers).toBe(3);
      expect(body.room.seats[0].name).toBe('Host');
      expect(body.room.seats[0]).not.toHaveProperty('tokenHash');

      const combinedLogs = logSpy.mock.calls.map((args) => args.join(' ')).join('\n');
      expect(combinedLogs).toContain('"event":"room_created"');
      expect(combinedLogs).not.toContain(body.sessionToken);
    } finally {
      logSpy.mockRestore();
    }
  });

  it('rejects oversized and invalid create payloads', async () => {
    const oversized = await SELF.fetch('https://example.com/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'a'.repeat(MAX_HTTP_BODY_BYTES), maxPlayers: 2 }),
    });
    expect(oversized.status).toBe(400);
    await expect(oversized.json()).resolves.toMatchObject({ error: 'PAYLOAD_TOO_LARGE' });

    const malformed = await SELF.fetch('https://example.com/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{invalid',
    });
    expect(malformed.status).toBe(400);
    await expect(malformed.json()).resolves.toMatchObject({ error: 'INVALID_REQUEST' });

    const badVariant = await SELF.fetch('https://example.com/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Host', maxPlayers: 2, variantId: 'nope' }),
    });
    expect(badVariant.status).toBe(400);
    await expect(badVariant.json()).resolves.toMatchObject({ error: 'UNSUPPORTED_VARIANT' });

    const todRoom = await SELF.fetch('https://example.com/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Host', maxPlayers: 2, variantId: 'truth-or-dare' }),
    });
    expect(todRoom.status).toBe(201);
    const todBody = (await todRoom.json()) as CreateRoomResponse;
    expect(todBody.room.variantId).toBe('truth-or-dare');
    expect(todBody.room.promptDeadlineMs).toBeNull();
  });

  it('joins an open room and rejects missing, invalid, and full rooms', async () => {
    const createRes = await SELF.fetch('https://example.com/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Host', maxPlayers: 2 }),
    });
    const created = (await createRes.json()) as CreateRoomResponse;

    // Lowercase/spaced room code normalizes cleanly.
    const joinRes = await SELF.fetch(
      `https://example.com/rooms/${created.code.toLowerCase()}/join`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ nickname: 'Guest' }),
      }
    );
    expect(joinRes.status).toBe(200);
    const joined = (await joinRes.json()) as JoinRoomResponse;
    expect(joined.code).toBe(created.code);
    expect(joined.sessionToken).toMatch(/^[0-9a-f]{64}$/);
    expect(joined.room.seats).toHaveLength(2);

    const fullRes = await SELF.fetch(`https://example.com/rooms/${created.code}/join`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Third' }),
    });
    expect(fullRes.status).toBe(409);
    await expect(fullRes.json()).resolves.toMatchObject({ error: 'ROOM_FULL' });

    const missingRes = await SELF.fetch('https://example.com/rooms/ZZZZ99/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Ghost' }),
    });
    expect(missingRes.status).toBe(404);
    await expect(missingRes.json()).resolves.toMatchObject({ error: 'ROOM_NOT_FOUND' });

    const badCodeRes = await SELF.fetch('https://example.com/rooms/BAD!/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Ghost' }),
    });
    expect(badCodeRes.status).toBe(400);
    await expect(badCodeRes.json()).resolves.toMatchObject({ error: 'INVALID_ROOM_CODE' });
  });

  it('validates room code, Upgrade header, and existence on GET /rooms/:code/ws', async () => {
    const createRes = await SELF.fetch('https://example.com/rooms', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Host', maxPlayers: 2 }),
    });
    const created = (await createRes.json()) as CreateRoomResponse;

    const badCode = await SELF.fetch('https://example.com/rooms/000000/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(badCode.status).toBe(400);

    const noUpgrade = await SELF.fetch(`https://example.com/rooms/${created.code}/ws`);
    expect(noUpgrade.status).toBe(426);
    await expect(noUpgrade.json()).resolves.toMatchObject({ error: 'UPGRADE_REQUIRED' });

    const missing = await SELF.fetch('https://example.com/rooms/YYYY88/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(missing.status).toBe(404);
    await expect(missing.json()).resolves.toMatchObject({ error: 'ROOM_NOT_FOUND' });

    const ok = await SELF.fetch(`https://example.com/rooms/${created.code}/ws`, {
      headers: { Upgrade: 'websocket' },
    });
    expect(ok.status).toBe(101);
    ok.webSocket?.accept();
    ok.webSocket?.close();
  });

  it('returns 400 for malformed percent-encoded room codes and rejects duplicate createRoom collisions', async () => {
    const badJoin = await SELF.fetch('https://example.com/rooms/%E0%A4%A/join', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nickname: 'Guest' }),
    });
    expect(badJoin.status).toBe(400);
    await expect(badJoin.json()).resolves.toMatchObject({ error: 'INVALID_ROOM_CODE' });

    const badWs = await SELF.fetch('https://example.com/rooms/%E0%A4%A/ws', {
      headers: { Upgrade: 'websocket' },
    });
    expect(badWs.status).toBe(400);
    await expect(badWs.json()).resolves.toMatchObject({ error: 'INVALID_ROOM_CODE' });

    const stub = env.ROOMS.getByName('COLL23');
    const first = await stub.createRoom({
      code: 'COLL23',
      nickname: 'First',
      maxPlayers: 2,
      variantId: 'classic',
    });
    expect(first.ok).toBe(true);

    const collision = await stub.createRoom({
      code: 'COLL23',
      nickname: 'Second',
      maxPlayers: 2,
      variantId: 'classic',
    });
    expect(collision).toEqual({ ok: false, error: 'CODE_EXISTS' });
  });
});
