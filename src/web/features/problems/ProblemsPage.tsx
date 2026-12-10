import { useMemo, useState } from 'react';
import { CheckCircle2, FileJson, Link2, RefreshCw, Tag, TriangleAlert, Wand2 } from 'lucide-react';
import type { Diagnostic, DiagnosticLevel } from '../../../shared/api.ts';
import type { QuickFix } from '../../../shared/model/index.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  SegmentedControl,
  Skeleton,
  Spinner,
  toast
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { byLevel, diagnosticWhere } from '../../app/diagnostics.tsx';
import { useDocuments } from '../../store/documents.ts';
import { countByLevel, diagnosticChain, useChains, useDiagnostics } from '../../store/project.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';
import { DiagnosticList } from './DiagnosticList.tsx';
import { FIX_ALL_CODES, fixAll, safeFixes } from './quickfix.tsx';
import { plural } from '../../lib/format.ts';

type LevelFilter = 'all' | DiagnosticLevel;
type Grouping = 'file' | 'chain' | 'code';

interface Group {
  key: string;
  title: string;
  kind: 'file' | 'chain' | 'code';
  /** Parts (by chain inside a file); one without a title otherwise. */
  parts: { title: string | null; link?: string; items: Diagnostic[] }[];
  items: Diagnostic[];
  count: ReturnType<typeof countByLevel>;
}

const KIND_LABEL: Record<Group['kind'], string> = { file: 'File', chain: 'Chain', code: 'Kind' };

/** Where clicking a diagnostic goes: the chain page with the process and path, or the config editor. */
export function openDiagnostic(d: Diagnostic, chain: string | undefined, configFile: string | undefined): void {
  if (chain) navigate(paths.chain(chain, { process: d.process?.split(/\s*›\s*/).pop(), path: d.path }));
  else if (d.fileId && d.fileId === configFile) navigate(paths.config(d.path));
}

function groupOf<T>(items: T[], key: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) map.set(key(item), [...(map.get(key(item)) ?? []), item]);
  return map;
}

export function ProblemsPage({ level }: { level?: string }) {
  const status = useDocuments(s => s.status);
  const validation = useDocuments(s => s.validation);
  const docs = useDocuments(s => s.docs);
  const diagnostics = useDiagnostics();
  const chains = useChains();
  const project = useProjectModel();
  const [grouping, setGrouping] = useState<Grouping>('file');
  const [onlyFixable, setOnlyFixable] = useState(false);
  const filter: LevelFilter = level === 'error' || level === 'warning' || level === 'info' ? level : 'all';
  const counts = countByLevel(diagnostics);
  const configFile = Object.values(docs).find(d => d.kind === 'config')?.id;

  // The fixes of each diagnostic, for the project as edited.
  const fixes = useMemo(() => {
    const map = new Map<Diagnostic, QuickFix[]>();
    for (const d of diagnostics) map.set(d, safeFixes(project, d));
    return map;
  }, [diagnostics, project]);
  const fixesOf = (d: Diagnostic): QuickFix[] => fixes.get(d) ?? [];
  const fixableCount = diagnostics.filter(d => (fixes.get(d)?.length ?? 0) > 0).length;

  const groups = useMemo<Group[]>(() => {
    const visible = diagnostics
      .filter(d => filter === 'all' || d.level === filter)
      .filter(d => !onlyFixable || (fixes.get(d)?.length ?? 0) > 0)
      .sort(byLevel);
    const chainOf = (d: Diagnostic) => diagnosticChain(d, chains) ?? null;
    if (grouping === 'code') {
      return [...groupOf(visible, d => d.code).entries()]
        .sort(([, a], [, b]) => b.length - a.length)
        .map(([code, items]) => ({
          key: code,
          title: code,
          kind: 'code' as const,
          parts: [{ title: null, items }],
          items,
          count: countByLevel(items)
        }));
    }
    if (grouping === 'chain') {
      return [...groupOf(visible, d => chainOf(d) ?? `\u0000${d.fileId ?? d.file ?? 'Project'}`).entries()].map(
        ([key, items]) => {
          const isChain = !key.startsWith('\u0000');
          return {
            key,
            title: isChain ? key : key.slice(1),
            kind: isChain ? ('chain' as const) : ('file' as const),
            parts: [{ title: null, items }],
            items,
            count: countByLevel(items)
          };
        }
      );
    }
    return [...groupOf(visible, d => d.fileId ?? d.file ?? 'Project').entries()].map(([file, items]) => ({
      key: file,
      title: file,
      kind: 'file' as const,
      parts: [...groupOf(items, d => chainOf(d) ?? '').entries()].map(([chain, list]) => ({
        title: chain || null,
        ...(chain ? { link: chain } : {}),
        items: list
      })),
      items,
      count: countByLevel(items)
    }));
  }, [diagnostics, filter, onlyFixable, fixes, chains, grouping]);

  const fixKind = (code: string, fixable: Diagnostic[]) => {
    const outcome = fixAll(fixable);
    if (!outcome.stopped)
      toast({
        tone: 'success',
        title: `Fixed ${plural(outcome.applied, 'problem')} of ${code}`,
        description: 'One undo step each. Nothing is written until you save.'
      });
    else
      toast({
        tone: 'warning',
        title: `Fixed ${outcome.applied} of ${fixable.length}, then stopped`,
        description: `${diagnosticWhere(outcome.stopped.diagnostic) || outcome.stopped.diagnostic.code}: ${outcome.stopped.message}`,
        duration: 12_000
      });
  };

  return (
    <Page>
      <PageHeader
        title="Problems"
        description={
          validation.ofDrafts
            ? 'What runnerty validate finds in the project with your unsaved changes.'
            : 'What runnerty validate finds in the project, by file, chain or kind.'
        }
        toolbar={
          <>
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
            <SegmentedControl
              label="Quick fix"
              value={onlyFixable ? 'fixable' : 'any'}
              onValueChange={v => setOnlyFixable(v === 'fixable')}
              options={[
                { value: 'any', label: 'Any' },
                { value: 'fixable', label: `Fixable ${fixableCount}` }
              ]}
            />
            <span className="ml-auto text-2xs text-fg-3">Group by</span>
            <SegmentedControl
              label="Group by"
              value={grouping}
              onValueChange={setGrouping}
              options={[
                { value: 'file', label: 'File' },
                { value: 'chain', label: 'Chain' },
                { value: 'code', label: 'Kind' }
              ]}
            />
          </>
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
            title={diagnostics.length ? 'Nothing here' : 'No problems'}
            description={
              diagnostics.length
                ? onlyFixable
                  ? 'None of these has a quick fix at this level: open each one to change it.'
                  : 'Choose another level to see the rest.'
                : 'runnerty validate accepts the project as it is.'
            }
          />
        </Card>
      ) : (
        groups.map(group => {
          const fixable = group.items.filter(d => fixesOf(d).length > 0);
          const canFixAll = group.kind === 'code' && FIX_ALL_CODES.has(group.key) && fixable.length > 1;
          return (
            <section key={group.key} aria-label={`${KIND_LABEL[group.kind]} ${group.title}`}>
              <Card>
                <CardHeader
                  icon={group.kind === 'code' ? <Tag /> : group.kind === 'chain' ? <Link2 /> : <FileJson />}
                  title={
                    group.kind === 'chain' ? (
                      <a href={paths.chain(group.title)} className="font-mono text-[12.5px] hover:underline">
                        {group.title}
                      </a>
                    ) : (
                      <span className="font-mono text-[12.5px]">{group.title}</span>
                    )
                  }
                  actions={
                    <>
                      {group.count.error > 0 && <Badge tone="error">{plural(group.count.error, 'error')}</Badge>}
                      {group.count.warning > 0 && (
                        <Badge tone="warning">{plural(group.count.warning, 'warning')}</Badge>
                      )}
                      {group.count.info > 0 && <Badge tone="info">{group.count.info} info</Badge>}
                      {fixable.length > 0 && <Badge tone="accent">{fixable.length} fixable</Badge>}
                      {canFixAll && (
                        <Button size="sm" icon={<Wand2 />} onClick={() => fixKind(group.key, fixable)}>
                          Fix all of this kind ({fixable.length})
                        </Button>
                      )}
                    </>
                  }
                />
                {group.parts.map(({ title, link, items }) => (
                  <section key={title ?? '-'} className="border-t border-line">
                    {(title || group.parts.length > 1) && (
                      <h3 className="flex items-center gap-2 bg-tile/40 px-4 py-1.5 text-2xs font-medium text-fg-3">
                        {link ? (
                          <a href={paths.chain(link)} className="font-semibold text-fg-2 hover:text-fg">
                            {title}
                          </a>
                        ) : (
                          (title ?? 'File')
                        )}
                        <span className="tabular">{items.length}</span>
                      </h3>
                    )}
                    <DiagnosticList
                      diagnostics={items}
                      showFile={group.kind !== 'file'}
                      fixesOf={fixesOf}
                      onSelect={d => openDiagnostic(d, diagnosticChain(d, chains) ?? undefined, configFile)}
                    />
                  </section>
                ))}
              </Card>
            </section>
          );
        })
      )}
    </Page>
  );
}
