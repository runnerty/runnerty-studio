/**
 * A development page for the run view alone (not part of the production build: Vite builds index.html only).
 * Open /features/run/dev/harness.html?token=… on the Vite dev server: a chain picker, "Run chain", the Run
 * panel as the chain page's bottom panel shows it, and the overlay the canvas would paint, as a table.
 */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import '../../../styles/index.css';
import { queryClient } from '../../../client/queries.ts';
import { connectEvents, onStudioEvent } from '../../../client/events.ts';
import { useConnection } from '../../../client/connection.ts';
import { useDocuments } from '../../../store/documents.ts';
import { useChains } from '../../../store/project.ts';
import { Button, Card, CardHeader, Select, StatusDot, Toaster, TooltipProvider } from '../../../ui/index.ts';
import { RunDialogHost, RunPanel, openRunDialog, useRunOverlay, useRunPanelRequest, useRunStore } from '../index.ts';

// For scripts driving the harness (e2e/run.shots.ts).
(window as unknown as { __runStore: typeof useRunStore }).__runStore = useRunStore;

function OverlayTable({ chainId }: { chainId: string }) {
  const overlay = useRunOverlay(chainId);
  if (!overlay) return <p className="px-4 pb-4 text-xs text-fg-3">No overlay (no run, or hidden).</p>;
  return (
    <div className="px-4 pb-4 font-mono text-[11px]">
      {Object.entries(overlay.nodes).map(([key, node]) => (
        <div key={key} data-overlay-key={key} className="flex items-center gap-2 border-b border-line py-1">
          <StatusDot status={node.status} label={null} />
          <span className="w-56 text-fg">{key}</span>
          <span className="w-20 text-fg-2">{node.status}</span>
          <span className="w-56 text-fg-3">{node.counts ? JSON.stringify(node.counts) : ''}</span>
          <span className="truncate text-fg-3">{node.reason ?? ''}</span>
        </div>
      ))}
      {Object.values(overlay.containers).map(item => (
        <div key={item.id} className="flex gap-2 py-1 text-fg-3">
          container {item.id}: {item.status} · {item.rows.length} rows · {item.failed} failed
        </div>
      ))}
    </div>
  );
}

function Harness() {
  const session = useConnection(s => s.session);
  const chains = useChains();
  const [chainId, setChainId] = useState<string>('');
  const request = useRunPanelRequest();
  const current = chainId || chains[0]?.id || '';

  useEffect(() => {
    if (session !== 'ok') return;
    void useDocuments.getState().load();
    const off = [
      connectEvents(),
      onStudioEvent(event => {
        if (event.type === 'files') useDocuments.getState().handleFiles(event.changed, event.removed);
      })
    ];
    return () => off.forEach(fn => fn());
  }, [session]);

  if (session !== 'ok') return <p className="p-6 text-sm text-fg-2">Session: {session}</p>;
  return (
    <div className="flex min-h-screen flex-col gap-4 bg-canvas p-6">
      <div className="flex items-center gap-3">
        <h1 className="text-lg font-semibold text-fg">Run view harness</h1>
        <Select
          label="Chain"
          value={current}
          onValueChange={setChainId}
          options={chains.map(chain => ({ value: chain.id, label: chain.id }))}
          className="w-64"
        />
        <Button variant="primary" onClick={() => openRunDialog(current)} disabled={!current}>
          Run chain
        </Button>
        <span data-testid="panel-request" className="text-2xs text-fg-3">
          {request ? `runPanelRequest: ${request.chainId} ${request.runId} #${request.tick}` : 'runPanelRequest: none'}
        </span>
      </div>
      <Card>
        <CardHeader title="Overlay" description="useRunOverlay(chainId), as the canvas receives it." />
        {current && <OverlayTable chainId={current} />}
      </Card>
      <Card className="overflow-hidden">
        <div className="border-b border-line px-3 py-2 text-xs font-medium text-fg">Run</div>
        <div style={{ height: 260 }}>{current && <RunPanel chainId={current} />}</div>
      </Card>
      <RunDialogHost />
    </div>
  );
}

async function boot(): Promise<void> {
  if (import.meta.env.VITE_MOCK === '1') await import('../../../dev/mock.ts');
  const { startSession } = await import('../../../client/session.ts');
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <TooltipProvider delayDuration={350}>
          <Harness />
          <Toaster />
        </TooltipProvider>
      </QueryClientProvider>
    </StrictMode>
  );
  await startSession();
}

void boot();
