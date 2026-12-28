import { SELF } from 'cloudflare:test';
import { describe, expect, it } from 'vitest';

describe('worker health smoke', () => {
  it('responds with ok and executes shared engine inside workerd', async () => {
    const response = await SELF.fetch('https://example.com/health');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true, engineVersion: 1 });
  });
});
