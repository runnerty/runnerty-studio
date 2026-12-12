import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { FileDoc } from '../../src/shared/api.ts';
import { copyDemo, listenEvents, sleep, startStudio, waitFor, type Studio } from './helpers.ts';

let demo: ReturnType<typeof copyDemo>;
let studio: Studio;

beforeEach(async () => {
  demo = copyDemo();
  studio = await startStudio(demo.project);
});

afterEach(async () => {
  await studio?.close();
  demo?.remove();
});

const filesEvents = (events: any[]): any[] => events.filter(event => event.type === 'files');

describe('events and watching', () => {
  it('sends hello first, as data lines', async () => {
    const stream = await listenEvents(studio);
    await waitFor(() => stream.events.length > 0);
    expect(stream.events[0]).toEqual({ type: 'hello', studio: expect.any(String) });
    expect(stream.raw()).toMatch(/data: \{"type":"hello"/);
    stream.close();
  });

  it('a second tab reading the documents does not consume an edit before the watcher announces it', async () => {
    const stream = await listenEvents(studio);
    try {
      const file = path.join(demo.dir, 'chains', 'stock-alerts.json');
      appendFileSync(file, ' ');
      const docs: FileDoc[] = (await studio.api('GET', '/api/documents')).json.files;
      const edited = docs.find(doc => doc.path === file)!;
      expect(edited.text).toBe(readFileSync(file, 'utf8'));
      const event = await waitFor(() => filesEvents(stream.events)[0], 3000);
      expect(event.changed).toEqual([edited]);
    } finally {
      stream.close();
    }
  });

  it('announces an external edit once', async () => {
    const stream = await listenEvents(studio);
    const file = path.join(demo.dir, 'chains', 'stock-alerts.json');
    const text = readFileSync(file, 'utf8').replace('"name": "', '"name": "Edited: ');
    writeFileSync(file, text);
    const event = await waitFor(() => filesEvents(stream.events)[0]);
    expect(event.changed.map((doc: FileDoc) => doc.id)).toEqual(['chains/stock-alerts.json']);
    expect(event.changed[0].text).toBe(text);
    expect(event.removed).toEqual([]);
    // Writing the same content again is no change.
    writeFileSync(file, text);
    await sleep(600);
    expect(filesEvents(stream.events)).toHaveLength(1);
    stream.close();
  });

  it('announces a save of the Studio once, not twice', async () => {
    const stream = await listenEvents(studio);
    const docs: FileDoc[] = (await studio.api('GET', '/api/documents')).json.files;
    const chain = docs.find(doc => doc.id === 'chains/stock-alerts.json')!;
    const draft = chain.text.replace('"name": "', '"name": "Saved: ');
    const res = await studio.api('POST', '/api/save', { files: [{ id: chain.id, text: draft, baseHash: chain.hash }] });
    expect(res.json.ok).toBe(true);
    await sleep(800);
    const events = filesEvents(stream.events);
    expect(events).toHaveLength(1);
    expect(events[0].changed.map((doc: FileDoc) => doc.id)).toEqual([chain.id]);
    stream.close();
  });

  it('follows the plan: a chain removed from it is announced as removed', async () => {
    const stream = await listenEvents(studio);
    const plan = path.join(demo.dir, 'plan.json');
    const json = JSON.parse(readFileSync(plan, 'utf8'));
    json.chains = json.chains.filter((entry: { chain_path: string }) => !entry.chain_path.includes('demo-reset'));
    writeFileSync(plan, JSON.stringify(json, null, 2) + '\n');
    const event = await waitFor(() => filesEvents(stream.events)[0]);
    expect(event.changed.map((doc: FileDoc) => doc.id)).toEqual(['plan.json']);
    expect(event.removed).toEqual(['chains/demo-reset.json']);
    stream.close();
  });

  it('an env change is a project event, without values', async () => {
    const stream = await listenEvents(studio);
    appendFileSync(path.join(demo.dir, '.env'), '\nNEW_NAME=new-secret-value-xyz\n');
    await waitFor(() => stream.events.find(event => event.type === 'project'));
    const info = await studio.api('GET', '/api/project');
    expect(info.json.env.names).toContainEqual({ name: 'NEW_NAME', set: true });
    expect(info.text).not.toContain('new-secret-value-xyz');
    expect(stream.raw()).not.toContain('new-secret-value-xyz');
    stream.close();
  });

  it('forwards run snapshots and log lines of the RunService', async () => {
    const stream = await listenEvents(studio);
    const run = (await studio.api('POST', '/api/runs', { chain: 'ORDERS_PIPELINE' })).json;
    studio.runs.emitLog(run.id, [{ seq: 1, at: new Date().toISOString(), stream: 'stdout', text: 'hello' }]);
    await waitFor(() => stream.events.find(event => event.type === 'run-log'));
    expect(stream.events.find(event => event.type === 'run')?.run.id).toBe(run.id);
    expect(stream.events.find(event => event.type === 'run-log')).toMatchObject({
      id: run.id,
      lines: [{ text: 'hello' }]
    });
    stream.close();
  });
});

describe('what the watcher leaves out', () => {
  it('a folder that is a project of its own (package.json or .git) is not watched; the project itself is', async () => {
    const { mkdirSync } = await import('node:fs');
    const { ProjectWatcher } = await import('../../src/server/watch.ts');
    const app = path.join(demo.dir, 'portal');
    mkdirSync(path.join(app, 'src'), { recursive: true });
    writeFileSync(path.join(app, 'package.json'), '{}');
    const repo = path.join(demo.dir, 'vendor', 'clone');
    mkdirSync(path.join(repo, '.git'), { recursive: true });
    mkdirSync(path.join(demo.dir, 'sql'), { recursive: true });
    const watcher = new ProjectWatcher(demo.project, { load: async () => [], onFiles: () => {}, onProject: () => {} });
    const ignored = (file: string): boolean =>
      (watcher as unknown as { ignored: (file: string) => boolean }).ignored(path.join(demo.dir, file));
    expect(ignored('portal')).toBe(true);
    expect(ignored('portal/src/index.ts')).toBe(true);
    expect(ignored('vendor/clone')).toBe(true);
    expect(ignored('vendor')).toBe(false);
    expect(ignored('sql')).toBe(false);
    expect(ignored('chains/stock-alerts.json')).toBe(false);
    expect(ignored('package.json')).toBe(false);
    expect(ignored('config.json')).toBe(false);
  });
});
