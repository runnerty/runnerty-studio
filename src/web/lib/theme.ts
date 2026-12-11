import { create } from 'zustand';
import { getT } from '../i18n/index.ts';

/**
 * The colour theme: System (the default: follows `prefers-color-scheme`, live), Light or Dark. The choice is kept in
 * localStorage (nothing kept means System). `public/theme.js` applies it before the first paint; this module keeps
 * it applied afterwards: the setting control, the system preference changing, another tab changing the setting.
 *
 * Applying is setting `data-theme` on <html> (styles/tokens.css has a set of tokens per theme) and the
 * `color-scheme` meta, so native scrollbars and form controls follow.
 */
export type ThemeSetting = 'system' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

/** Also read by public/theme.js: keep the two in step. */
export const THEME_KEY = 'studio.theme';

/** The name of a setting in the active language: System, Light, Dark. */
export function themeLabel(setting: ThemeSetting): string {
  return getT('app')(`theme.${setting}`);
}

function readSetting(): ThemeSetting {
  try {
    const stored = window.localStorage.getItem(THEME_KEY);
    return stored === 'light' || stored === 'dark' ? stored : 'system';
  } catch {
    return 'system';
  }
}

const lightQuery = (): MediaQueryList | null =>
  typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: light)') : null;

/** What the system asks for. Without a preference the Studio is dark (its reference look). */
function systemTheme(): ResolvedTheme {
  return lightQuery()?.matches ? 'light' : 'dark';
}

function resolve(setting: ThemeSetting): ResolvedTheme {
  return setting === 'system' ? systemTheme() : setting;
}

function apply(theme: ResolvedTheme): void {
  const root = document.documentElement;
  if (root.dataset.theme !== theme) {
    // A switch is instant: without this, every element with a colour transition would fade at its own pace.
    if (root.dataset.theme) {
      root.setAttribute('data-theme-switching', '');
      requestAnimationFrame(() => requestAnimationFrame(() => root.removeAttribute('data-theme-switching')));
    }
    root.dataset.theme = theme;
  }
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
}

interface ThemeState {
  setting: ThemeSetting;
  resolved: ResolvedTheme;
  setTheme: (setting: ThemeSetting) => void;
}

export const useTheme = create<ThemeState>(set => {
  const setting = typeof window === 'undefined' ? 'system' : readSetting();
  return {
    setting,
    resolved: typeof window === 'undefined' ? 'dark' : resolve(setting),
    setTheme: next => {
      try {
        if (next === 'system') window.localStorage.removeItem(THEME_KEY);
        else window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // Not kept (site data blocked): it still applies to this page.
      }
      set({ setting: next, resolved: resolve(next) });
    }
  };
});

/** Keeps the page in the chosen theme. Called once at start; returns a function that stops it (for tests). */
export function startTheme(): () => void {
  const sync = () => {
    const { setting, resolved } = useTheme.getState();
    const next = resolve(setting);
    if (next !== resolved) useTheme.setState({ resolved: next });
    else apply(resolved);
  };
  const stopStore = useTheme.subscribe(state => apply(state.resolved));
  apply(useTheme.getState().resolved);
  const query = lightQuery();
  query?.addEventListener('change', sync);
  // The setting changed in another tab of the Studio.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== THEME_KEY) return;
    const setting = readSetting();
    useTheme.setState({ setting, resolved: resolve(setting) });
  };
  window.addEventListener('storage', onStorage);
  return () => {
    stopStore();
    query?.removeEventListener('change', sync);
    window.removeEventListener('storage', onStorage);
  };
}
