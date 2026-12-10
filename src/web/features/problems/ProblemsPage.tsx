import { useMemo } from 'react';
import { CheckCircle2, FileJson, RefreshCw, TriangleAlert } from 'lucide-react';
import type { Diagnostic, DiagnosticLevel } from '../../../shared/api.ts';
import { Badge, Button, Card, CardHeader, EmptyState, SegmentedControl, Skeleton, Spinner } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { byLevel } from '../../app/diagnostics.tsx';
import { useDocuments } from '../../store/documents.ts';
import { countByLevel, diagnosticChain, useChains, useDiagnostics } from '../../store/project.ts';
import { DiagnosticList } from './DiagnosticList.tsx';
import { plural } from '../../lib/format.ts';

type LevelFilter = 'all' | DiagnosticLevel;

interface FileGroup {
  file: string;
  kind?: string;
  chains: { chain: string | null; items: Diagnostic[] }[];
  count: ReturnType<typeof countByLevel>;
}

/** Where clicking a diagnostic goes: the chain page with the process and path, or the config editor. */
export function openDiagnostic(d: Diagnostic, chain: string | undefined, configFile: string | undefined): void {
  if (chain) navigate(paths.chain(chain, { process: d.process?.split(/\s*›\s*/).pop(), path: d.path }));
  else if (d.fileId && d.fileId === configFile) navigate(paths.config(d.path));
}

export function ProblemsPage({ level }: { level?: string }) {
  const status = useDocuments(s => s.status);
  const validation = useDocuments(s => s.validation);
  const docs = useDocuments(s => s.docs);
  const diagnostics = useDiagnostics();
  const chains = useChains();
  const filter: LevelFilter = level === 'error' || level === 'warning' || level === 'info' ? level : 'all';
  const counts = countByLevel(diagnostics);
  const configFile = Object.values(docs).find(d => d.kind === 'config')?.id;

  const groups = useMemo<FileGroup[]>(() => {
    const visible = diagnostics.filter(d => filter === 'all' || d.level === filter).sort(byLevel);
    const files = new Map<string, Diagnostic[]>();
    for (const d of visible) {
      const key = d.fileId ?? d.file ?? 'Project';
      files.set(key, [...(files.get(key) ?? []), d]);
    }
    return [...files.entries()].map(([file, items]) => {
      const byChain = new Map<string | null, Diagnostic[]>();
      for (const d of items) {
        const chain = diagnosticChain(d, chains) ?? null;
        byChain.set(chain, [...(byChain.get(chain) ?? []), d]);
      }
      return {
        file,
        kind: docs[file]?.kind,
        chains: [...byChain.entries()].map(([chain, list]) => ({ chain, items: list })),
        count: countByLevel(items)
      };
    });
  }, [diagnostics, filter, chains, docs]);

  return (
    <Page>
      <PageHeader
        title="Problems"
        description={
          validation.ofDrafts
            ? 'What runnerty validate finds in the project with your unsaved changes.'
            : 'What runnerty validate finds in the project, by file and chain.'
        }
        toolbar={
          <SegmentedControl
            label="Level"
            value={filter}
            onValueChange={v => navigate(paths.problems(v === 'all' ? undefined : v), { replace: true })}
            options={[
              { value: 'all', label: `All ${diagnostics.length}` },
              { value: 'error', label: `Errors ${counts.error}` },
              { value: 'warning', label: `Warnings ${counts.warning}` },
              { value: 'info', label: `Info ${counts.info}` }
            ]}
          />
        }
        actions={
          <>
            {validation.status === 'pending' && (
              <span className="flex items-center gap-1.5 text-2xs text-fg-3" role="status">
                <Spinner className="size-3" /> Checking
              </span>
            )}
            <Button icon={<RefreshCw />} onClick={() => useDocuments.getState().validateNow()}>
              Validate again
            </Button>
          </>
        }
      />
      {validation.status === 'failed' && validation.error && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-card border border-[color-mix(in_srgb,var(--rs-error)_30%,transparent)] bg-error-soft px-4 py-2.5 text-xs text-fg"
        >
          <TriangleAlert className="size-4 text-error" aria-hidden="true" />
          runnerty validate could not run: {validation.error}. The list shows the last result.
        </div>
      )}
      {status !== 'ready' || validation.status === 'idle' ? (
        <div className="flex flex-col gap-3">
          <Skeleton className="h-32" />
          <Skeleton className="h-48" />
        </div>
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CheckCircle2 />}
            title={diagnostics.length ? 'Nothing at this level' : 'No problems'}
            description={
              diagnostics.length
                ? 'Choose another level to see the rest.'
                : 'runnerty validate accepts the project as it is.'
            }
          />
        </Card>
      ) : (
        groups.map(group => (
          <Card key={group.file}>
            <CardHeader
              icon={<FileJson />}
              title={<span className="font-mono text-[12.5px]">{group.file}</span>}
              actions={
                <>
                  {group.count.error > 0 && <Badge tone="error">{plural(group.count.error, 'error')}</Badge>}
                  {group.count.warning > 0 && <Badge tone="warning">{plural(group.count.warning, 'warning')}</Badge>}
                  {group.count.info > 0 && <Badge tone="info">{group.count.info} info</Badge>}
                </>
              }
            />
            {group.chains.map(({ chain, items }) => (
              <section key={chain ?? '-'} className="border-t border-line">
                {(chain || group.chains.length > 1) && (
                  <h3 className="flex items-center gap-2 bg-tile/40 px-4 py-1.5 text-2xs font-medium text-fg-3">
                    {chain ? (
                      <a href={paths.chain(chain)} className="font-semibold text-fg-2 hover:text-fg">
                        {chain}
                      </a>
                    ) : (
                      'File'
                    )}
                    <span className="tabular">{items.length}</span>
                  </h3>
                )}
                <DiagnosticList diagnostics={items} onSelect={d => openDiagnostic(d, chain ?? undefined, configFile)} />
              </section>
            ))}
          </Card>
        ))
      )}
    </Page>
  );
}
