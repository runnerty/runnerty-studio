import net from 'node:net';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createStudioServer } from '../../src/server/index.ts';
import { BAD_PORTS, isBadPort } from '../../src/shared/bad-ports.ts';
import { copyDemo, FakeRuns, REPO } from './helpers.ts';

function free(port: number): Promise<boolean> {
  return new Promise(resolve => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
}

describe('ports that browsers refuse to open', () => {
  it('are the bad ports of the Fetch standard', () => {
    for (const port of [5060, 5061, 6000, 6665, 6669, 10080, 22, 25]) expect(isBadPort(port)).toBe(true);
    for (const port of [4400, 4401, 5062, 8080, 3000]) expect(isBadPort(port)).toBe(false);
    expect(BAD_PORTS.size).toBe(83);
  });

  it('are skipped when the server looks for a free port', async () => {
    if (!(await free(5060)) || !(await free(5061)) || !(await free(5062))) return; // (busy on this machine: nothing to show)
    const demo = copyDemo();
    const server = await createStudioServer({
      project: demo.project,
      runs: new FakeRuns(),
      port: 5060,
      webDir: path.join(REPO, '.tmp', 'no-web'),
      catalog: { offline: true, cacheDir: null }
    });
    try {
      expect(server.port).toBe(5062);
    } finally {
      await server.close();
      demo.remove();
    }
  });
});
