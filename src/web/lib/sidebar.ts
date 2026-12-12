import { useEffect } from 'react';
import { create } from 'zustand';
import { matches } from '../app/keymap.ts';

/**
 * Whether the sidebar is shown. Hidden, the main panel takes the whole width; the toggle of the top bar, the
 * command palette and ⌘B bring it back. The choice is kept in localStorage (nothing kept means shown) and follows
 * another tab of the Studio changing it.
 */
export const SIDEBAR_KEY = 'studio.sidebar';

/** The id of the sidebar element, for the `aria-controls` of the toggle. */
export const SIDEBAR_ID = 'studio-sidebar';

/** The id of the toggle of the top bar: the focus goes there when the sidebar hides with the focus inside. */
export const SIDEBAR_TOGGLE_ID = 'studio-sidebar-toggle';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function readSidebarOpen(): boolean {
  try {
    return storage()?.getItem(SIDEBAR_KEY) !== 'hidden';
  } catch {
    return true;
  }
}

interface SidebarState {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
}

export const useSidebar = create<SidebarState>((set, get) => ({
  open: readSidebarOpen(),
  setOpen: open => {
    try {
      if (open) storage()?.removeItem(SIDEBAR_KEY);
      else storage()?.setItem(SIDEBAR_KEY, 'hidden');
    } catch {
      // Not kept (site data blocked): it still applies to this page.
    }
    if (!open && typeof document !== 'undefined') {
      // Hidden, the sidebar is inert: a focus left inside would fall to <body>.
      const sidebar = document.getElementById(SIDEBAR_ID);
      if (sidebar?.contains(document.activeElement)) document.getElementById(SIDEBAR_TOGGLE_ID)?.focus();
    }
    set({ open });
  },
  toggle: () => get().setOpen(!get().open)
}));

/** ⌘B anywhere shows or hides the sidebar; another tab changing it applies here too. Called once at the root. */
export function useSidebarShortcut(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !matches('sidebar', event)) return;
      event.preventDefault();
      useSidebar.getState().toggle();
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key !== null && event.key !== SIDEBAR_KEY) return;
      useSidebar.setState({ open: readSidebarOpen() });
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('storage', onStorage);
    };
  }, []);
}
