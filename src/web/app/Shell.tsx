import type { ReactNode } from 'react';
import { Sidebar } from './Sidebar.tsx';
import { TopBar } from './TopBar.tsx';

/** The frame of every screen: the sidebar on the app background, the main panel as an inset card. */
export function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-full bg-app">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-control focus:bg-pill focus:px-3 focus:py-1.5 focus:text-xs focus:text-on-light"
      >
        Skip to content
      </a>
      <Sidebar />
      <div className="flex min-w-0 flex-1 flex-col py-2 pr-2">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-card border border-line bg-canvas">
          <TopBar />
          <main id="main" tabIndex={-1} className="relative min-h-0 flex-1 overflow-auto outline-none">
            {children}
          </main>
        </div>
      </div>
    </div>
  );
}
