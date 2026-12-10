import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { buildProjectModel, type ProjectModel } from '../../../shared/model/index.ts';
import { queryClient } from '../../client/queries.ts';
import { editorDocuments, useDocuments } from '../../store/documents.ts';
import { TooltipProvider } from '../../ui/index.ts';

/**
 * Mounts a dialog in a root of its own (with the app's query client and tooltips), so it can be opened from
 * anywhere (a menu, the palette, the canvas). `render` gets `done`: call it with the answer; the root goes away
 * after the closing animation and the promise resolves with that answer.
 */
export function mountDialog<T>(render: (done: (value: T) => void) => ReactNode): Promise<T> {
  return new Promise(resolve => {
    const host = document.createElement('div');
    host.dataset.chainActionDialog = '';
    document.body.appendChild(host);
    const root = createRoot(host);
    let finished = false;
    const done = (value: T) => {
      if (finished) return;
      finished = true;
      // Let the closing animation of the dialog run before the root goes.
      window.setTimeout(() => {
        root.unmount();
        host.remove();
        resolve(value);
      }, 120);
    };
    root.render(
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={350}>{render(done)}</TooltipProvider>
      </QueryClientProvider>
    );
  });
}

/** The project as the editor sees it now (drafts, new files in, removed files out), outside React. */
export function currentProject(): ProjectModel {
  return buildProjectModel(editorDocuments(useDocuments.getState()));
}
