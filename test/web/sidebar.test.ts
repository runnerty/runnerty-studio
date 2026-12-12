import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { matches } from '../../src/web/app/keymap.ts';

/** A localStorage of a Map, on a `window` stub (the unit tests run in node). */
function stubStorage(initial: Record<string, string> = {}): Map<string, string> {
  const data = new Map(Object.entries(initial));
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key)
    }
  });
  return data;
}

async function load() {
  vi.resetModules();
  return import('../../src/web/lib/sidebar.ts');
}

describe('sidebar visibility', () => {
  beforeEach(() => vi.unstubAllGlobals());
  afterEach(() => vi.unstubAllGlobals());

  it('is shown when nothing is kept', async () => {
    stubStorage();
    const { useSidebar } = await load();
    expect(useSidebar.getState().open).toBe(true);
  });

  it('starts hidden when it was hidden before', async () => {
    stubStorage({ 'studio.sidebar': 'hidden' });
    const { useSidebar } = await load();
    expect(useSidebar.getState().open).toBe(false);
  });

  it('keeps the choice: hidden is stored, shown removes the key', async () => {
    const data = stubStorage();
    const { useSidebar, SIDEBAR_KEY } = await load();
    useSidebar.getState().toggle();
    expect(useSidebar.getState().open).toBe(false);
    expect(data.get(SIDEBAR_KEY)).toBe('hidden');
    useSidebar.getState().toggle();
    expect(useSidebar.getState().open).toBe(true);
    expect(data.has(SIDEBAR_KEY)).toBe(false);
  });

  it('still toggles when the storage throws', async () => {
    vi.stubGlobal('window', {
      get localStorage(): Storage {
        throw new Error('blocked');
      }
    });
    const { useSidebar } = await load();
    expect(useSidebar.getState().open).toBe(true);
    useSidebar.getState().setOpen(false);
    expect(useSidebar.getState().open).toBe(false);
  });

  it('⌘B and Ctrl+B are its shortcut, not B alone nor ⌘⇧B', () => {
    const key = (k: string, mods: Partial<Record<'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey', boolean>> = {}) => ({
      key: k,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
      ...mods
    });
    expect(matches('sidebar', key('b', { metaKey: true }))).toBe(true);
    expect(matches('sidebar', key('b', { ctrlKey: true }))).toBe(true);
    expect(matches('sidebar', key('b'))).toBe(false);
    expect(matches('sidebar', key('B', { metaKey: true, shiftKey: true }))).toBe(false);
  });
});
