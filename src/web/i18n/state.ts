/**
 * The language the Studio is shown in right now. lib/language.ts decides it (the setting, the browser) and sets it
 * here; everything that translates or formats reads it from here. Kept apart from the setting so the core can be
 * used and tested without a browser.
 */
import { useSyncExternalStore } from 'react';
import { SOURCE_LANGUAGE } from './languages.ts';
import type { Language } from './languages.ts';

let active: Language = SOURCE_LANGUAGE;
const listeners = new Set<() => void>();

/** The active language. Outside React, read it when it is needed (not once at import). */
export function getLanguage(): Language {
  return active;
}

/** Makes `language` the active one and tells every subscriber (`useLanguage`, `useT`). */
export function setActiveLanguage(language: Language): void {
  if (language === active) return;
  active = language;
  listeners.forEach(listener => listener());
}

/** Calls `listener` after every change of the active language. Returns the function that stops it. */
export function onLanguageChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The active language, in a component: it renders again when the language changes. */
export function useLanguage(): Language {
  return useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
}
