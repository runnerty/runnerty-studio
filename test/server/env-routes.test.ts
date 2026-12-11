import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EnvChange, EnvStatus } from '../../src/shared/api.ts';
import { locateProject, parseEnvFile } from '../../src/server/project.ts';
import { copyDemo, listenEvents, rawRequest, REPO, sleep, startStudio, waitFor, type Studio } from './helpers.ts';

// The routes of the environment: write-only values in the env file, names from and to .env.example, the env file
// in .gitignore. A value is sent once and never comes back: not in an answer, an event or an error.

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;

const SECRET = "S3cr3t value #with $tricky 'quotes' = ünïcødé";

beforeEach(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
});

afterEach(async () => {
  await studio?.close();
  demo?.remove();
});

const envText = () => readFileSync(path.join(demo.dir, '.env'), 'utf8');
const envMap = () => parseEnvFile(envText());

describe('GET /api/env', () => {
  it('says names and states, the example, and whether .gitignore covers the env file', async () => {
    writeFileSync(path.join(demo.dir, '.env'), 'MYSQL_HOST=db\nMYSQL_PASSWORD=\nEXTRA=1\n');
    const res = await studio.api('GET', '/api/env');
    expect(res.status).toBe(200);
    const status = res.json as EnvStatus;
    expect(status).toMatchObject({ file: '.env', exists: true, fromFlag: false, writable: true });
    expect(status.names).toEqual([
      { name: 'MYSQL_HOST', set: true },
      { name: 'MYSQL_PASSWORD', set: false },
      { name: 'EXTRA', set: true }
    ]);
    expect(status.example).toMatchObject({ file: '.env.example', exists: true });
    expect(status.example.names).toContain('WEBHOOK_APIKEY');
    expect(status.gitignore).toEqual({ exists: false, covers: false, line: '.env' });
    writeFileSync(path.join(demo.dir, '.gitignore'), 'node_modules\n.env\n');
    expect(((await studio.api('GET', '/api/env')).json as EnvStatus).gitignore?.covers).toBe(true);
  });

  it('needs the session; changes need the header and a same origin', async () => {
    for (const [method, route] of [
      ['GET', '/api/env'],
      ['POST', '/api/env/value'],
      ['POST', '/api/env/from-example'],
      ['POST', '/api/env/example'],
      ['POST', '/api/env/gitignore']
    ]) {
      const res = await rawRequest(studio.port, method, route, {
        headers: method === 'POST' ? { 'content-type': 'application/json', 'x-runnerty-studio': '1' } : {},
        body: method === 'POST' ? JSON.stringify({ name: 'A', value: SECRET, write: true }) : undefined
      });
      expect(res.status, `${method} ${route}`).toBe(401);
      expect(res.text).not.toContain(SECRET);
    }
    const body = JSON.stringify({ name: 'NEW_SECRET', value: SECRET });
    const noHeader = await rawRequest(studio.port, 'POST', '/api/env/value', {
      headers: { 'content-type': 'application/json', cookie: studio.cookie },
      body
    });
    expect(noHeader.status).toBe(403);
    expect(noHeader.json.code).toBe('missing-header');
    const foreign = await studio.api(
      'POST',
      '/api/env/value',
      { name: 'NEW_SECRET', value: SECRET },
      {
        origin: 'http://evil.example.com'
      }
    );
    expect(foreign.status).toBe(403);
    expect(foreign.json.code).toBe('bad-origin');
    expect(envMap().has('NEW_SECRET')).toBe(false);
  });
});

describe('POST /api/env/value', () => {
  it('writes the value, keeps the rest of the file, and never sends the value back', async () => {
    const before = envText();
    const events = await listenEvents(studio);
    const res = await studio.api('POST', '/api/env/value', { name: 'MYSQL_PASSWORD', value: SECRET });
    expect(res.status).toBe(200);
    expect(res.text).not.toContain(SECRET);
    expect((res.json as EnvStatus).names).toContainEqual({ name: 'MYSQL_PASSWORD', set: true });
    expect(envMap().get('MYSQL_PASSWORD')).toBe(SECRET);
    // Only that line changed.
    const changed = envText()
      .split('\n')
      .filter((line, index) => line !== before.split('\n')[index]);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatch(/^MYSQL_PASSWORD=/);
    // The browser is told to read the names again (and the watcher says it too); no event carries the value.
    await waitFor(() => events.events.some(event => event.type === 'project'));
    await sleep(600);
    expect(events.raw()).not.toContain(SECRET);
    expect(events.raw()).not.toContain(JSON.stringify(SECRET).slice(1, -1));
    events.close();
  });

  it('adds a new name, and creates the env file with mode 0600 when there is none', async () => {
    rmSync(path.join(demo.dir, '.env'));
    const res = await studio.api('POST', '/api/env/value', { name: 'NEW_SECRET', value: 'abc' });
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('abc"');
    expect(envText()).toBe('NEW_SECRET=abc\n');
    expect(statSync(path.join(demo.dir, '.env')).mode & 0o777).toBe(0o600);
    chmodSync(path.join(demo.dir, '.env'), 0o640);
    await studio.api('POST', '/api/env/value', { name: 'OTHER', value: 'xyz' });
    expect(statSync(path.join(demo.dir, '.env')).mode & 0o777).toBe(0o640);
    expect(envText()).toBe('NEW_SECRET=abc\nOTHER=xyz\n');
  });

  it('generates a key on the server, writes it and never sends it back', async () => {
    const events = await listenEvents(studio);
    const res = await studio.api('POST', '/api/env/value', { name: 'HOOKS_APIKEY', generate: 'key' });
    expect(res.status).toBe(200);
    expect((res.json as EnvStatus).names).toContainEqual({ name: 'HOOKS_APIKEY', set: true });
    const key = envMap().get('HOOKS_APIKEY') ?? '';
    // 32 random bytes in base64url: 43 characters, safe in a header and in an env file without quotes.
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(res.text).not.toContain(key);
    await waitFor(() => events.events.some(event => event.type === 'project'));
    await sleep(300);
    expect(events.raw()).not.toContain(key);
    events.close();
    // Another one each time.
    await studio.api('POST', '/api/env/value', { name: 'HOOKS_APIKEY', generate: 'key' });
    expect(envMap().get('HOOKS_APIKEY')).not.toBe(key);
    // A value and a generated key together, or another kind of generated value, are refused.
    for (const body of [
      { name: 'HOOKS_APIKEY', generate: 'key', value: 'x' },
      { name: 'HOOKS_APIKEY', generate: 'password' }
    ]) {
      const refused = await studio.api('POST', '/api/env/value', body);
      expect(refused.status).toBe(400);
      expect(refused.json.code).toBe('env-bad-value');
    }
  });

  it('refuses bad names and values with a reason, never with the value', async () => {
    const before = envText();
    const cases: [unknown, unknown, string][] = [
      ['1ABC', SECRET, 'env-bad-name'],
      ['A-B', SECRET, 'env-bad-name'],
      ['A B', SECRET, 'env-bad-name'],
      [42, SECRET, 'env-bad-name'],
      ['GOOD', `${SECRET}\nINJECTED=1`, 'env-value-line-break'],
      ['GOOD', `${SECRET}\r`, 'env-value-line-break'],
      ['GOOD', `${SECRET} `, 'env-value-line-break'],
      ['GOOD', `${SECRET}\0`, 'env-value-nul'],
      ['GOOD', `${SECRET} \` "`, 'env-value-quotes'],
      ['GOOD', SECRET.repeat(2000), 'env-value-too-long'],
      ['GOOD', 42, 'env-bad-value'],
      ['GOOD', undefined, 'env-bad-value']
    ];
    for (const [name, value, code] of cases) {
      const res = await studio.api('POST', '/api/env/value', { name, value });
      expect(res.status, code).toBe(400);
      expect(res.json.code).toBe(code);
      expect(res.text).not.toContain('S3cr3t');
    }
    const array = await studio.api('POST', '/api/env/value', [SECRET]);
    expect(array.status).toBe(400);
    expect(array.text).not.toContain('S3cr3t');
    const broken = await studio.api('POST', '/api/env/value', undefined, {});
    expect(broken.status).toBe(400);
    const invalid = await rawRequest(studio.port, 'POST', '/api/env/value', {
      headers: { cookie: studio.cookie, 'x-runnerty-studio': '1', 'content-type': 'application/json' },
      body: `{"name":"A","value":"${SECRET}"`
    });
    expect(invalid.status).toBe(400);
    expect(invalid.text).not.toContain('S3cr3t');
    expect(envText()).toBe(before);
  });

  it('leaves the file as it was when the write fails, without saying the value', async () => {
    await studio.close();
    studio = await startStudio(demo.project, {
      envHooks: {
        rename: async () => {
          throw new Error('disk full');
        }
      }
    });
    const before = envText();
    const res = await studio.api('POST', '/api/env/value', { name: 'MYSQL_PASSWORD', value: SECRET });
    expect(res.status).toBe(500);
    expect(res.text).not.toContain('S3cr3t');
    expect(envText()).toBe(before);
  });

  it('hides the new value at once in what the server sends (a run log right after)', async () => {
    const events = await listenEvents(studio);
    await studio.api('POST', '/api/env/value', { name: 'MYSQL_PASSWORD', value: 'fresh-password-42' });
    studio.runs.emitLog('run-1', [
      { seq: 1, at: new Date().toISOString(), stream: 'stdout', text: 'connecting with fresh-password-42' }
    ]);
    const log = await waitFor(() => events.events.find(event => event.type === 'run-log'));
    expect(JSON.stringify(log)).toContain('‹hidden›');
    expect(events.raw()).not.toContain('fresh-password-42');
    events.close();
  });

  it('does not write an env file outside the project (--env-file)', async () => {
    const outside = path.join(REPO, '.tmp', `outside-${randomBytes(5).toString('hex')}`);
    mkdirSync(outside, { recursive: true });
    const file = path.join(outside, 'prod.env');
    writeFileSync(file, 'A=1\n');
    try {
      await studio.close();
      const { project } = locateProject({ dir: demo.dir, envFile: file });
      studio = await startStudio(project);
      const status = (await studio.api('GET', '/api/env')).json as EnvStatus;
      expect(status).toMatchObject({ fromFlag: true, writable: false, gitignore: null, exists: true });
      const res = await studio.api('POST', '/api/env/value', { name: 'A', value: SECRET });
      expect(res.status).toBe(403);
      expect(res.json.code).toBe('env-outside-project');
      expect(res.text).not.toContain('S3cr3t');
      expect(readFileSync(file, 'utf8')).toBe('A=1\n');
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  });

  it('writes the --env-file given at start when it is inside the project', async () => {
    mkdirSync(path.join(demo.dir, 'env'));
    const file = path.join(demo.dir, 'env', 'dev.env');
    writeFileSync(file, '# dev\nA=1\n');
    await studio.close();
    const { project } = locateProject({ dir: demo.dir, envFile: file });
    studio = await startStudio(project);
    const status = (await studio.api('GET', '/api/env')).json as EnvStatus;
    expect(status).toMatchObject({ file: 'env/dev.env', fromFlag: true, writable: true });
    expect(status.gitignore).toEqual({ exists: false, covers: false, line: '/env/dev.env' });
    const before = envText();
    expect((await studio.api('POST', '/api/env/value', { name: 'B', value: 'two' })).status).toBe(200);
    expect(readFileSync(file, 'utf8')).toBe('# dev\nA=1\nB=two\n');
    expect(envText()).toBe(before);
  });
});

describe('.env.example and .gitignore', () => {
  it('creates the env file from the example: a preview first, values only when asked', async () => {
    rmSync(path.join(demo.dir, '.env'));
    const preview = await studio.api('POST', '/api/env/from-example', {});
    expect(preview.status).toBe(200);
    const change = preview.json as EnvChange;
    expect(change).toMatchObject({ file: '.env', create: true, written: false });
    expect(change.lines.map(line => line.text)).toContain('MYSQL_PASSWORD=');
    expect(existsSync(path.join(demo.dir, '.env'))).toBe(false);

    const withValues = (await studio.api('POST', '/api/env/from-example', { values: true })).json as EnvChange;
    expect(JSON.stringify(withValues)).not.toContain('change-me-demo-key');
    expect(withValues.lines.find(line => line.text === 'WEBHOOK_APIKEY=')?.copied).toBe(true);

    const written = (await studio.api('POST', '/api/env/from-example', { write: true })).json as EnvChange;
    expect(written.written).toBe(true);
    expect(statSync(path.join(demo.dir, '.env')).mode & 0o777).toBe(0o600);
    expect([...envMap().values()].every(value => value === '')).toBe(true);
    expect(envText()).toContain('# MySQL of docker-compose.yml');
    expect(written.status.names.every(name => !name.set)).toBe(true);
  });

  it('copies the values of the example when asked, and adds only missing names to an env file', async () => {
    writeFileSync(path.join(demo.dir, '.env'), 'MYSQL_PASSWORD=mine\n');
    const res = await studio.api('POST', '/api/env/from-example', { values: true, write: true });
    expect(res.status).toBe(200);
    expect(res.text).not.toContain('mine');
    expect(res.text).not.toContain('change-me-demo-key');
    expect(envMap().get('MYSQL_PASSWORD')).toBe('mine');
    expect(envMap().get('WEBHOOK_APIKEY')).toBe('change-me-demo-key');
    expect(envText().startsWith('MYSQL_PASSWORD=mine\n')).toBe(true);
  });

  it('adds the names the project reads to .env.example, never a value', async () => {
    writeFileSync(path.join(demo.dir, '.env.example'), '# names\nMYSQL_HOST=127.0.0.1\n');
    writeFileSync(path.join(demo.dir, '.env'), `MYSQL_HOST=db\nLOCAL_ONLY=${SECRET.replace(/'/g, '')}\n`);
    const preview = (await studio.api('POST', '/api/env/example', { names: ['DRAFT_NAME'] })).json as EnvChange;
    expect(preview.written).toBe(false);
    expect(preview.lines.map(line => line.text)).toEqual([
      'LOCAL_ONLY=',
      'DRAFT_NAME=',
      'MYSQL_DATABASE=',
      'MYSQL_PASSWORD=',
      'MYSQL_PORT=',
      'MYSQL_USER=',
      'WEBHOOK_APIKEY=',
      'WEBHOOK_PORT='
    ]);
    const res = await studio.api('POST', '/api/env/example', { names: ['DRAFT_NAME'], write: true });
    expect(res.status).toBe(200);
    const example = readFileSync(path.join(demo.dir, '.env.example'), 'utf8');
    expect(example.startsWith('# names\nMYSQL_HOST=127.0.0.1\nLOCAL_ONLY=\n')).toBe(true);
    expect(example).not.toContain('S3cr3t');
    expect(example).not.toContain('=db');
    const bad = await studio.api('POST', '/api/env/example', { names: ['bad name'] });
    expect(bad.status).toBe(400);
  });

  it('adds the env file to .gitignore after a preview', async () => {
    writeFileSync(path.join(demo.dir, '.gitignore'), 'node_modules');
    const preview = (await studio.api('POST', '/api/env/gitignore', {})).json as EnvChange;
    expect(preview).toMatchObject({ file: '.gitignore', create: false, written: false, lines: [{ text: '.env' }] });
    expect(readFileSync(path.join(demo.dir, '.gitignore'), 'utf8')).toBe('node_modules');
    const written = (await studio.api('POST', '/api/env/gitignore', { write: true })).json as EnvChange;
    expect(written.written).toBe(true);
    expect(written.status.gitignore?.covers).toBe(true);
    expect(readFileSync(path.join(demo.dir, '.gitignore'), 'utf8')).toBe('node_modules\n.env\n');
    const again = (await studio.api('POST', '/api/env/gitignore', { write: true })).json as EnvChange;
    expect(again).toMatchObject({ written: false, lines: [] });
  });

  it('tells the browser when .gitignore or .env.example change outside the Studio', async () => {
    for (const file of ['.gitignore', '.env.example']) {
      const events = await listenEvents(studio);
      await sleep(200);
      writeFileSync(path.join(demo.dir, file), 'X=\n');
      await waitFor(() => events.events.some(event => event.type === 'project'));
      events.close();
    }
  });

  it('says when there is no .env.example', async () => {
    rmSync(path.join(demo.dir, '.env.example'));
    const res = await studio.api('POST', '/api/env/from-example', { write: true });
    expect(res.status).toBe(409);
    expect(res.json.code).toBe('env-no-example');
  });
});
