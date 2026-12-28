import { DurableObject } from 'cloudflare:workers';
import { createMatch } from '../../src/engine';

export class RoomDurableObject extends DurableObject<Env> {
  async fetch(): Promise<Response> {
    return new Response('Not found', { status: 404 });
  }
}

export default {
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/health') {
      const sample = createMatch({
        seed: 1,
        players: [
          { id: 'p1', name: 'Red', color: 'red', kind: 'human' },
          { id: 'p2', name: 'Yellow', color: 'yellow', kind: 'human' },
        ],
      });
      return Response.json({ ok: true, engineVersion: sample.version });
    }
    return Response.json({ error: 'NOT_FOUND' }, { status: 404 });
  },
} satisfies ExportedHandler<Env>;
