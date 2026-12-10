/**
 * A development-only page that mounts the inspector alone, for screenshots and scripted checks:
 *
 *   VITE_MOCK=1 node_modules/.bin/vite --port 5202 --strictPort
 *   http://127.0.0.1:5202/features/inspector/dev/harness.html?chain=ORDERS_PIPELINE&sel=node:GET_PENDING
 *
 * Query: `fixture=demo|plan-reference` (the files served), `chain=ID`, `sel=chain|node:KEY|edge:KEY`,
 * `plant=1` (adds unknown keys to the fixture texts, to check that edits keep them), `diag=1` (adds a
 * sample `outside-value-in-shell-command` diagnostic on ALERT, as `runnerty validate` gives it, to see it shown).
 * It is not part of the build: Vite builds only src/web/index.html.
 *
 * The mock API serves the module list without schemas: this page fills them from the installed modules, and
 * for `fixture=plan-reference` answers /api/documents with that fixture.
 */
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import '../../../styles/index.css';
import type { FileDoc, FileKind, ProjectInfo } from '../../../../shared/api.ts';
import { queryClient } from '../../../client/queries.ts';
import { useDocuments, currentText } from '../../../store/documents.ts';
import { installEditorShortcuts } from '../../../store/shortcuts.ts';
import { Button, CodeEditor, Select, Toaster, TooltipProvider, cn } from '../../../ui/index.ts';
import { useChainEditor, useProjectModel } from '../../chain-editor/useChainEditor.ts';
import { useEditorSelection, type EditorSelection } from '../../chain-editor/selection.ts';
import { Inspector } from '../index.ts';

const params = new URLSearchParams(window.location.search);
const fixture = params.get('fixture') ?? 'demo';
const plant = params.get('plant') === '1';
const sampleDiagnostic = params.get('diag') === '1';

const schemas = import.meta.glob('../../../../../node_modules/@runnerty/*/schema.json', {
  eager: true,
  import: 'default'
}) as Record<string, { definitions?: { config?: Record<string, unknown>; params?: Record<string, unknown> } }>;

const planReference = import.meta.glob('../../../../../test/fixtures/plan-reference/**/*.json', {
  query: '?raw',
  import: 'default',
  eager: true
}) as Record<string, string>;

/** Unknown keys planted in the fixtures: every scripted edit must keep them. */
const PLANTS: [file: string, after: string, insert: string][] = [
  ['chains/orders-pipeline.json', '"queue": "shop_db",', ' "x_chain_keep": true,'],
  ['chains/orders-pipeline.json', '"id": "GET_PENDING",', ' "x_process_keep": { "note": "planted" },'],
  ['chains/orders-pipeline.json', '"id": "mysql_shop",', ' "x_exec_keep": 1,'],
  ['chains/orders-pipeline.json', '"id": "ALERT",', ' "x_row_keep": [1, 2],'],
  ['chains/order-export.json', '"id": "CLOSE",', ' "x_close_keep": "planted",']
];

function plantInto(file: FileDoc): FileDoc {
  let text = file.text;
  for (const [id, after, insert] of PLANTS) {
    if (id !== file.id) continue;
    const at = text.indexOf(after);
    if (at !== -1) text = text.slice(0, at + after.length) + insert + text.slice(at + after.length);
  }
  return { ...file, text };
}

function kindOf(id: string): FileKind | null {
  if (id === 'config.json') return 'config';
  if (id === 'plan.json') return 'plan';
  if (id.startsWith('chains/')) return 'chain';
  if (id.endsWith('.test.json')) return 'test';
  return null;
}

function planReferenceFiles(): FileDoc[] {
  return Object.entries(planReference)
    .map(([path, text]) => ({ id: path.replace(/^.*plan-reference\//, ''), text }))
    .filter(entry => kindOf(entry.id) !== null)
    .map(entry => ({
      id: entry.id,
      path: `/projects/plan-reference/${entry.id}`,
      kind: kindOf(entry.id) as FileKind,
      writable: true,
      text: entry.text,
      hash: `h${entry.text.length}`,
      prettierStable: true,
      eol: '\n' as const
    }));
}

function installOverrides(): void {
  const previous = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      window.location.href
    );
    if (url.pathname === '/api/documents' && fixture === 'plan-reference') {
      return json({ files: planReferenceFiles().map(file => (plant ? plantInto(file) : file)) });
    }
    const response = await previous(input, init);
    if (url.pathname === '/api/project' && response.ok) {
      const project = (await response.json()) as ProjectInfo;
      for (const module of project.modules) {
        const folder = module.name.replace('@runnerty/', '');
        const found = Object.entries(schemas).find(([path]) => path.includes(`/@runnerty/${folder}/`))?.[1];
        if (found?.definitions && !module.schema.params)
          module.schema = { config: found.definitions.config, params: found.definitions.params };
      }
      if (fixture === 'plan-reference') project.name = 'plan-reference';
      return json(project);
    }
    if (url.pathname === '/api/validate' && sampleDiagnostic && response.ok) {
      const result = (await response.json()) as { diagnostics: unknown[] };
      result.diagnostics.push({
        level: 'warning',
        code: 'outside-value-in-shell-command',
        chain: 'ORDERS_PIPELINE__PER_ORDER',
        process: 'ALERT',
        path: 'exec.command',
        message:
          '@ITEM(customer) can come from outside the plan (a field of the row of the for_each) and is written in the text of a shell command: it is run as shell.',
        suggestion: 'Give it in "env" ("env": { "CUSTOMER": "@ITEM(customer)" }) and write "$CUSTOMER" in the command.'
      });
      return json(result);
    }
    if (url.pathname === '/api/documents' && plant && response.ok) {
      const set = (await response.json()) as { files: FileDoc[] };
      return json({ files: set.files.map(plantInto) });
    }
    return response;
  };
}

function json(data: unknown): Response {
  return new Response(JSON.stringify(data), { status: 200, headers: { 'content-type': 'application/json' } });
}

function parseSelection(text: string | null): EditorSelection {
  if (!text || text === 'chain') return { kind: 'chain' };
  if (text.startsWith('edge:')) return { kind: 'edge', id: text.slice(5) };
  return { kind: 'node', key: text.replace(/^node:/, '') };
}

function Harness() {
  const status = useDocuments(state => state.status);
  const project = useProjectModel();
  const chains = project.chains.map(chain => chain.id).filter((id): id is string => Boolean(id));
  const [chainId, setChainId] = useState(
    params.get('chain') ?? (fixture === 'plan-reference' ? 'ORDER_EXPORT' : 'ORDERS_PIPELINE')
  );
  useEffect(() => {
    if (status === 'ready') useEditorSelection.getState().select(chainId, parseSelection(params.get('sel')));
    // (the status only: a chain renamed in the inspector is followed below, keeping its selection)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);
  // Follow the chain the inspector selects (a chain renamed with Rename…).
  const selected = useEditorSelection(state => state.chainId);
  if (selected && selected !== chainId && chains.includes(selected)) setChainId(selected);
  if (status !== 'ready') return <p className="p-6 text-xs text-fg-3">Loading {status}</p>;
  return (
    <div className="grid h-screen grid-cols-[220px_340px_minmax(0,1fr)] gap-3 bg-canvas p-3">
      <Controls chains={chains} chainId={chainId} onChain={setChainId} />
      <aside
        aria-label="Inspector"
        className="min-h-0 overflow-hidden rounded-card border border-line bg-card"
        data-testid="inspector"
      >
        <Inspector chainId={chainId} />
      </aside>
      <FileView chainId={chainId} />
    </div>
  );
}

function Controls({ chains, chainId, onChain }: { chains: string[]; chainId: string; onChain: (id: string) => void }) {
  const editor = useChainEditor(chainId);
  const selection = useEditorSelection(state => state.selection);
  const past = useDocuments(state => state.past.length);
  const select = (next: EditorSelection) => useEditorSelection.getState().select(chainId, next);
  const active = (next: EditorSelection) => JSON.stringify(next) === JSON.stringify(selection);
  return (
    <nav className="flex min-h-0 flex-col gap-2 overflow-y-auto rounded-card border border-line bg-card p-2.5 text-xs">
      <Select
        size="sm"
        label="Chain"
        value={chainId}
        onValueChange={id => {
          onChain(id);
          useEditorSelection.getState().select(id, { kind: 'chain' });
        }}
        options={chains.map(id => ({ value: id, label: id }))}
      />
      <div className="flex gap-1">
        <Button size="sm" onClick={() => useDocuments.getState().undo()} disabled={past === 0}>
          Undo
        </Button>
        <Button size="sm" onClick={() => useDocuments.getState().redo()}>
          Redo
        </Button>
      </div>
      <button type="button" className={item(active({ kind: 'chain' }))} onClick={() => select({ kind: 'chain' })}>
        Chain
      </button>
      <p className="mt-1 text-2xs text-fg-3">Nodes</p>
      {editor?.graph.nodes
        .filter(node => node.kind !== 'start')
        .map(node => (
          <button
            key={node.key}
            type="button"
            className={item(active({ kind: 'node', key: node.key }))}
            onClick={() => select({ kind: 'node', key: node.key })}
          >
            {node.key}
          </button>
        ))}
      <p className="mt-1 text-2xs text-fg-3">Edges</p>
      {editor?.graph.edges.map(edge => (
        <button
          key={edge.key}
          type="button"
          className={item(active({ kind: 'edge', id: edge.key }))}
          onClick={() => select({ kind: 'edge', id: edge.key })}
        >
          {edge.key}
        </button>
      ))}
    </nav>
  );
}

const item = (on: boolean) =>
  cn(
    'truncate rounded-[6px] px-2 py-1 text-left font-mono text-[11px]',
    on ? 'bg-pill text-on-light' : 'text-fg-2 hover:bg-tile'
  );

function FileView({ chainId }: { chainId: string }) {
  const editor = useChainEditor(chainId);
  const text = useDocuments(state => (editor ? currentText(state, editor.file.id) : undefined));
  return (
    <section className="flex min-h-0 flex-col overflow-hidden rounded-card border border-line bg-card">
      <header className="border-b border-line px-3 py-2 font-mono text-2xs text-fg-3">{editor?.file.id}</header>
      <div className="min-h-0 flex-1">
        <CodeEditor value={text ?? ''} label="File text" readOnly />
      </div>
    </section>
  );
}

const harness = {
  select: (chainId: string, selection: EditorSelection, focusPath?: (string | number)[]) =>
    useEditorSelection.getState().select(chainId, selection, focusPath ?? null),
  text: (fileId: string) => currentText(useDocuments.getState(), fileId),
  /** Replaces the draft of a file (to plant a case), as one undo step. */
  setText: (fileId: string, text: string) => useDocuments.getState().applyChange(fileId, text, { label: 'Harness' }),
  undo: () => useDocuments.getState().undo(),
  redo: () => useDocuments.getState().redo(),
  past: () => useDocuments.getState().past.map(entry => entry.label)
};
(window as unknown as { __harness: typeof harness }).__harness = harness;

async function boot(): Promise<void> {
  if (import.meta.env.VITE_MOCK === '1') await import('../../../dev/mock.ts');
  installOverrides();
  // Against the real server (no VITE_MOCK): `?token=` opens the session first.
  if (params.get('token')) await (await import('../../../client/session.ts')).startSession();
  installEditorShortcuts();
  void useDocuments.getState().load();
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
}

void boot();
