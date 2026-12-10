import type { IncomingMessage, ServerResponse } from 'node:http';
import type { StudioEvent } from '../shared/api.ts';

/** Server-sent events to the browser: `data: <json>\n\n`, a `hello` first and a comment every 15 s. */

export const HEARTBEAT_MS = 15_000;

export class EventHub {
  private readonly clients = new Set<ServerResponse>();
  private readonly timer: NodeJS.Timeout;
  private readonly hello: () => StudioEvent;
  /** Applied to every event before it is sent (hides env values). */
  private readonly transform: (event: StudioEvent) => StudioEvent;

  constructor(options: {
    hello: () => StudioEvent;
    transform?: (event: StudioEvent) => StudioEvent;
    heartbeatMs?: number;
  }) {
    this.hello = options.hello;
    this.transform = options.transform ?? (event => event);
    this.timer = setInterval(() => {
      for (const client of this.clients) client.write(': heartbeat\n\n');
    }, options.heartbeatMs ?? HEARTBEAT_MS);
    this.timer.unref();
  }

  get size(): number {
    return this.clients.size;
  }

  /** GET /api/events */
  connect(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store',
      connection: 'keep-alive',
      'x-content-type-options': 'nosniff',
      // No buffering by a proxy (the Vite dev server).
      'x-accel-buffering': 'no'
    });
    res.write(`retry: 2000\n\n`);
    this.clients.add(res);
    this.write(res, this.hello());
    const remove = (): void => {
      this.clients.delete(res);
    };
    req.on('close', remove);
    res.on('close', remove);
    res.on('error', remove);
  }

  private write(client: ServerResponse, event: StudioEvent): void {
    client.write(`data: ${JSON.stringify(this.transform(event))}\n\n`);
  }

  send(event: StudioEvent): void {
    for (const client of this.clients) this.write(client, event);
  }

  close(): void {
    clearInterval(this.timer);
    for (const client of this.clients) client.end();
    this.clients.clear();
  }
}
