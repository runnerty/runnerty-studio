/**
 * The title of the document and the focus on navigation. The title is the page's `<h1>` (and its area for a
 * detail page). On a navigation to another page (not a change of filters or view), the focus moves to that
 * `<h1>`, so a screen reader says where the user is and Tab starts at the top of the page.
 */
import { useEffect, useRef } from 'react';
import { pageArea, pageKey, useRoute } from './router.ts';
import { useLanguage } from '../i18n/index.ts';

const APP = 'Runnerty Studio';

function heading(): HTMLElement | null {
  return document.querySelector<HTMLElement>('#main h1');
}

export function PageFocus() {
  const route = useRoute();
  const key = pageKey(route);
  const language = useLanguage();
  const area = pageArea(route);
  // Read by the title: a change of language renames the area without moving the focus.
  const areaRef = useRef(area);
  areaRef.current = area;
  const first = useRef(true);

  useEffect(() => {
    const moveFocus = !first.current;
    first.current = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let observer: MutationObserver | undefined;
    const setTitle = () => {
      const text = heading()?.textContent?.trim();
      document.title = text ? [text, areaRef.current, APP].filter(Boolean).join(' · ') : APP;
    };
    const place = () => {
      const h1 = heading();
      // A page that is still loading has no heading yet: wait a little for it.
      if (!h1 && tries++ < 40) {
        timer = setTimeout(place, 75);
        return;
      }
      setTitle();
      const main = document.getElementById('main');
      if (main) {
        observer = new MutationObserver(setTitle);
        observer.observe(main, { subtree: true, childList: true, characterData: true });
      }
      if (!moveFocus) return;
      // Something inside the page took the focus already (a dialog, a field the page focuses): leave it.
      const active = document.activeElement;
      if (active && active !== document.body && main?.contains(active) && active !== main) return;
      if (active && active.closest('[role="dialog"]')) return;
      const target = h1 ?? main;
      if (!target) return;
      if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: false });
    };
    // After the new page has rendered.
    timer = setTimeout(place, 0);
    return () => {
      clearTimeout(timer);
      observer?.disconnect();
    };
  }, [key]);

  // The language changed: the title again (the h1's own text change is seen by the observer above).
  useEffect(() => {
    const text = heading()?.textContent?.trim();
    if (text) document.title = [text, areaRef.current, APP].filter(Boolean).join(' · ');
  }, [language]);

  return null;
}
