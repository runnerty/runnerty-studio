/**
 * A tiny router on the History API (no dependency). Routes are a closed list; `useRoute()` gives the current one.
 * Same-origin links (`<a href="/chains/X">`) are handled by a document-level click listener, so components can
 * use plain anchors (and keep open-in-new-tab, middle click and modifiers working as the browser does them).
 */
import { useSyncExternalStore } from 'react';
import { getT } from '../i18n/index.ts';

export type Route =
  | { name: 'overview' }
  | { name: 'chains' }
  /** The map of chains; `chain` is the chain selected in it. */
  | { name: 'map'; chain?: string }
  /** `process` and `path` point at what to focus (a diagnostic's target): the next wave's canvas and inspector. */
  | { name: 'chain'; id: string; process?: string; path?: string }
  /** `view`: list, day, week or month; `date`: a day of the period (YYYY-MM-DD); `tz`: local, chain or a zone. */
  | { name: 'schedules'; chain?: string; view?: string; date?: string; tz?: string }
  /** The durable scheduler's registry; `tab`: status, firings or deadlines, with the firings' filters. */
  | { name: 'scheduler'; tab?: string; chain?: string; state?: string; origin?: string }
  | { name: 'firing'; id: string }
  | { name: 'runs' }
  | { name: 'run'; id: string }
  /** Read-only watch of a running instance; `chain` is the watched chain shown. */
  | { name: 'watch'; chain?: string }
  /**
   * The tests: `file` and `case` (its index in `tests`, -1 for a single-case file) open a case; else the list,
   * with `tab` (cases or coverage), `chain` and `failed` (only failed cases) as filters.
   */
  | { name: 'tests'; file?: string; case?: string; tab?: string; chain?: string; failed?: string }
  | { name: 'config'; path?: string }
  | { name: 'modules' }
  | { name: 'environment' }
  | { name: 'problems'; level?: string }
  | { name: 'kit' }
  | { name: 'not-found'; path: string };

/** Whether the component kit page exists: in development and with the mock, never in a production build. */
export const kitEnabled = import.meta.env.DEV || import.meta.env.VITE_MOCK === '1';

function decode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseLocation(pathname: string, search: string): Route {
  const query = new URLSearchParams(search);
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean).map(decode);
  const opt = (key: string) => query.get(key) ?? undefined;
  switch (parts[0]) {
    case undefined:
      return { name: 'overview' };
    case 'chains':
      if (parts.length === 1) return { name: 'chains' };
      if (parts.length === 2) return { name: 'chain', id: parts[1], process: opt('process'), path: opt('path') };
      break;
    case 'map':
      if (parts.length === 1) return { name: 'map', chain: opt('chain') };
      break;
    case 'schedules':
      if (parts.length === 1)
        return { name: 'schedules', chain: opt('chain'), view: opt('view'), date: opt('date'), tz: opt('tz') };
      break;
    case 'scheduler':
      if (parts.length === 1)
        return { name: 'scheduler', tab: opt('tab'), chain: opt('chain'), state: opt('state'), origin: opt('origin') };
      if (parts.length === 3 && parts[1] === 'firings') return { name: 'firing', id: parts[2] };
      break;
    case 'runs':
      if (parts.length === 1) return { name: 'runs' };
      if (parts.length === 2) return { name: 'run', id: parts[1] };
      break;
    case 'watch':
      if (parts.length === 1) return { name: 'watch', chain: opt('chain') };
      break;
    case 'tests':
      if (parts.length === 1)
        return {
          name: 'tests',
          file: opt('file'),
          case: opt('case'),
          tab: opt('tab'),
          chain: opt('chain'),
          failed: opt('failed')
        };
      break;
    case 'config':
      if (parts.length === 1) return { name: 'config', path: opt('path') };
      break;
    case 'modules':
    case 'environment':
      if (parts.length === 1) return { name: parts[0] };
      break;
    case 'problems':
      if (parts.length === 1) return { name: 'problems', level: opt('level') };
      break;
    case '_kit':
      if (parts.length === 1 && kitEnabled) return { name: 'kit' };
      break;
  }
  return { name: 'not-found', path: pathname };
}

function withQuery(path: string, query: Record<string, string | undefined>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v) q.set(k, v);
  const s = q.toString();
  return s ? `${path}?${s}` : path;
}

/** Builders of every in-app href. */
export const paths = {
  overview: () => '/',
  chains: () => '/chains',
  chain: (id: string, focus?: { process?: string; path?: string }) =>
    withQuery(`/chains/${encodeURIComponent(id)}`, { process: focus?.process, path: focus?.path }),
  map: (chain?: string) => withQuery('/map', { chain }),
  schedules: (chain?: string, period?: { view?: string; date?: string; tz?: string }) =>
    withQuery('/schedules', { view: period?.view, date: period?.date, tz: period?.tz, chain }),
  scheduler: (query?: { tab?: string; chain?: string; state?: string; origin?: string }) =>
    withQuery('/scheduler', { ...query }),
  firing: (id: number | string) => `/scheduler/firings/${encodeURIComponent(String(id))}`,
  runs: () => '/runs',
  run: (id: string) => `/runs/${encodeURIComponent(id)}`,
  watch: (chain?: string) => withQuery('/watch', { chain }),
  tests: (query?: { file?: string; case?: string | number; tab?: string; chain?: string; failed?: boolean }) =>
    withQuery('/tests', {
      file: query?.file,
      case: query?.case === undefined ? undefined : String(query.case),
      tab: query?.tab,
      chain: query?.chain,
      failed: query?.failed ? '1' : undefined
    }),
  config: (path?: string) => withQuery('/config', { path }),
  modules: () => '/modules',
  environment: () => '/environment',
  problems: (level?: string) => withQuery('/problems', { level }),
  kit: () => '/_kit'
};

const listeners = new Set<() => void>();
let snapshot = { key: '', route: parseLocation('/', '') as Route };

function read(): Route {
  const key = window.location.pathname + window.location.search;
  if (key !== snapshot.key) snapshot = { key, route: parseLocation(window.location.pathname, window.location.search) };
  return snapshot.route;
}

function emit(): void {
  listeners.forEach(fn => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

window.addEventListener('popstate', emit);

/** Go to an in-app path. `replace` does not add a history entry. */
export function navigate(href: string, options?: { replace?: boolean }): void {
  const current = window.location.pathname + window.location.search + window.location.hash;
  if (href === current) return;
  if (options?.replace) window.history.replaceState(null, '', href);
  else window.history.pushState(null, '', href);
  emit();
  document.getElementById('main')?.scrollTo({ top: 0 });
}

export function useRoute(): Route {
  return useSyncExternalStore(subscribe, read, read);
}

/** The current pathname, for active states in the navigation. */
export function usePathname(): string {
  useRoute();
  return window.location.pathname;
}

/** Intercepts clicks on same-origin anchors without a target, download or modifier key. Returns the remover. */
export function installLinkInterception(): () => void {
  const onClick = (event: MouseEvent) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const anchor = (event.target as Element | null)?.closest?.('a');
    if (
      !anchor ||
      !anchor.href ||
      anchor.getAttribute('href')?.startsWith('#') ||
      anchor.target ||
      anchor.hasAttribute('download') ||
      anchor.dataset.external !== undefined
    )
      return;
    const url = new URL(anchor.href);
    if (url.origin !== window.location.origin || url.pathname.startsWith('/api/')) return;
    event.preventDefault();
    navigate(url.pathname + url.search + url.hash);
  };
  document.addEventListener('click', onClick);
  return () => document.removeEventListener('click', onClick);
}

/**
 * What makes a different page for the focus and the title: the screen and the item it shows, not its filters
 * or view (changing those keeps the focus where it is).
 */
export function pageKey(route: Route): string {
  switch (route.name) {
    case 'chain':
      return `chain:${route.id}`;
    case 'firing':
    case 'run':
      return `${route.name}:${route.id}`;
    case 'tests':
      return route.file ? `tests:${route.file}#${route.case ?? ''}` : 'tests';
    case 'not-found':
      return `not-found:${route.path}`;
    default:
      return route.name;
  }
}

/** The area of a detail page, for the document title (`ORDERS_PIPELINE · Chain · Runnerty Studio`). */
export function pageArea(route: Route): string | null {
  const t = getT('app');
  switch (route.name) {
    case 'chain':
      return t('area.chain');
    case 'run':
      return t('area.run');
    case 'firing':
      return t('area.scheduler');
    case 'tests':
      return route.file ? t('area.testCase') : null;
    default:
      return null;
  }
}
