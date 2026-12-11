import { create } from 'zustand';
import { LANGUAGES, getT, isLanguage, matchLanguage, setActiveLanguage } from '../i18n/index.ts';
import type { Language } from '../i18n/index.ts';
import { announce } from '../ui/announce.tsx';

/**
 * The language of the Studio: System (the default: follows `navigator.languages`, live), or one of the languages
 * chosen. The choice is kept in localStorage (nothing kept means System). `public/theme.js` sets `<html lang>`
 * before the first paint; this module keeps the language applied afterwards: the setting control, the browser's
 * languages changing, another tab changing the setting. Applying is making it the active language of the i18n
 * core (every `useT` renders again) and setting `<html lang>`.
 */
export type LanguageSetting = 'system' | Language;

/** Also read by public/theme.js: keep the two in step. */
export const LANGUAGE_KEY = 'studio.language';

function readSetting(): LanguageSetting {
  try {
    const stored = window.localStorage.getItem(LANGUAGE_KEY);
    return isLanguage(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

/** What the browser asks for: the first of its languages that the Studio has, else English. */
export function systemLanguage(): Language {
  if (typeof navigator === 'undefined') return 'en';
  return matchLanguage(navigator.languages?.length ? navigator.languages : [navigator.language]);
}

function resolve(setting: LanguageSetting): Language {
  return setting === 'system' ? systemLanguage() : setting;
}

function apply(language: Language): void {
  setActiveLanguage(language);
  if (typeof document !== 'undefined' && document.documentElement.lang !== language)
    document.documentElement.lang = language;
}

/** The name of a setting as the setting lists it: the languages by their own name, System in the page's language. */
export function languageSettingLabel(setting: LanguageSetting): string {
  return setting === 'system' ? getT('app')('language.system') : LANGUAGES[setting].name;
}

interface LanguageState {
  setting: LanguageSetting;
  resolved: Language;
  setLanguage: (setting: LanguageSetting) => void;
}

export const useLanguageSetting = create<LanguageState>((set, get) => {
  const setting = typeof window === 'undefined' ? 'system' : readSetting();
  return {
    setting,
    resolved: typeof window === 'undefined' ? 'en' : resolve(setting),
    setLanguage: next => {
      try {
        if (next === 'system') window.localStorage.removeItem(LANGUAGE_KEY);
        else window.localStorage.setItem(LANGUAGE_KEY, next);
      } catch {
        // Not kept (site data blocked): it still applies to this page.
      }
      set({ setting: next, resolved: resolve(next) });
      // Said in the new language: the store's subscriber (startLanguage) has applied it already.
      const t = getT('app');
      const name = LANGUAGES[get().resolved].name;
      announce(next === 'system' ? t('language.changedSystem', { name }) : t('language.changed', { name }));
    }
  };
});

/** Keeps the page in the chosen language. Called once at start; returns a function that stops it (for tests). */
export function startLanguage(): () => void {
  const stopStore = useLanguageSetting.subscribe(state => apply(state.resolved));
  apply(useLanguageSetting.getState().resolved);
  // The browser's languages changed (System follows them).
  const onLanguages = () => {
    const { setting, resolved } = useLanguageSetting.getState();
    const next = resolve(setting);
    if (next !== resolved) useLanguageSetting.setState({ resolved: next });
  };
  // The setting changed in another tab of the Studio.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== LANGUAGE_KEY) return;
    const setting = readSetting();
    useLanguageSetting.setState({ setting, resolved: resolve(setting) });
  };
  window.addEventListener('languagechange', onLanguages);
  window.addEventListener('storage', onStorage);
  return () => {
    stopStore();
    window.removeEventListener('languagechange', onLanguages);
    window.removeEventListener('storage', onStorage);
  };
}
