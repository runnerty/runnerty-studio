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
import { TranslateButton } from './TranslateButton.tsx';
import { FIX_ALL_CODES, fixAll, safeFixes } from './quickfix.tsx';
import { useT } from '../../i18n/index.ts';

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

const KIND_LABEL = { file: 'group.file', chain: 'group.chain', code: 'group.kind' } as const satisfies Record<
  Group['kind'],
  string
>;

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
  const t = useT('problems');
  const common = useT('common');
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
  const any = diagnostics.length > 0;
  // A level with nothing in it is not worth a segment (unless it is the one chosen, from the URL).
  const levels = (['error', 'warning', 'info'] as const).filter(l => counts[l] > 0 || filter === l);
  const LEVEL_LABEL = { error: 'filter.errors', warning: 'filter.warnings', info: 'filter.info' } as const;

  const groups = useMemo<Group[]>(() => {
    const visible = diagnostics
      .filter(d => filter === 'all' || d.level === filter)
      .filter(d => !onlyFixable || (fixes.get(d)?.length ?? 0) > 0)
      .sort(byLevel);
    const chainOf = (d: Diagnostic) => diagnosticChain(d, chains) ?? null;
    const projectName = t('group.project');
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
      return [...groupOf(visible, d => chainOf(d) ?? `\u0000${d.fileId ?? d.file ?? projectName}`).entries()].map(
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
    return [...groupOf(visible, d => d.fileId ?? d.file ?? projectName).entries()].map(([file, items]) => ({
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
  }, [diagnostics, filter, onlyFixable, fixes, chains, grouping, t]);

  const fixKind = (code: string, fixable: Diagnostic[]) => {
    const outcome = fixAll(fixable);
    if (!outcome.stopped)
      toast({
        tone: 'success',
        title: t('fix.allDone', { count: outcome.applied, code }),
        description: t('fix.allDoneHint')
      });
    else
      toast({
        tone: 'warning',
        title: t('fix.stopped', { applied: outcome.applied, total: fixable.length }),
        description: t('fix.stoppedAt', {
          where: diagnosticWhere(outcome.stopped.diagnostic) || outcome.stopped.diagnostic.code,
          message: outcome.stopped.message
        }),
        duration: 12_000
      });
  };

  return (
    <Page>
      <PageHeader
        title={t('page.title')}
        description={validation.ofDrafts ? t('page.descriptionDrafts') : t('page.description')}
        aside={validation.ofDrafts ? <Badge tone="accent">{t('page.drafts')}</Badge> : undefined}
        toolbar={
          any || filter !== 'all' ? (
            <>
              <SegmentedControl
                label={t('filter.level')}
                value={filter}
                onValueChange={v => navigate(paths.problems(v === 'all' ? undefined : v), { replace: true })}
                options={[
                  { value: 'all', label: t('filter.all', { count: diagnostics.length }) },
                  ...levels.map(l => ({ value: l, label: t(LEVEL_LABEL[l], { count: counts[l] }) }))
                ]}
              />
              {(fixableCount > 0 || onlyFixable) && (
                <SegmentedControl
                  label={t('filter.quickFix')}
                  value={onlyFixable ? 'fixable' : 'any'}
                  onValueChange={v => setOnlyFixable(v === 'fixable')}
                  options={[
                    { value: 'any', label: t('filter.any') },
                    { value: 'fixable', label: t('filter.fixable', { count: fixableCount }) }
                  ]}
                />
              )}
              <span className="ml-auto text-2xs text-fg-3">{t('filter.groupBy')}</span>
              <SegmentedControl
                label={t('filter.groupBy')}
                value={grouping}
                onValueChange={setGrouping}
                options={[
                  { value: 'file', label: t('group.file') },
                  { value: 'chain', label: t('group.chain') },
                  { value: 'code', label: t('group.kind') }
                ]}
              />
            </>
          ) : undefined
        }
        actions={
          <>
            {validation.status === 'pending' && (
              <span className="flex items-center gap-1.5 text-2xs text-fg-3" role="status">
                <Spinner className="size-3" /> {t('checking')}
              </span>
            )}
            {any && <TranslateButton size="md" />}
            <Button icon={<RefreshCw />} onClick={() => useDocuments.getState().validateNow()}>
              {t('validateAgain')}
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
          {t('validateFailed', { error: validation.error })}
        </div>
      )}
      {status !== 'ready' || !validation.validated ? (
        // Nothing known yet: the first validation has not answered (when it failed, the alert above says why).
        validation.status === 'failed' ? null : (
          <div className="flex flex-col gap-3">
            <Skeleton className="h-32" />
            <Skeleton className="h-48" />
          </div>
        )
      ) : !any ? (
        // (not after a validation that failed: the last good answer is old)
        validation.status === 'failed' ? null : (
          <p className="flex items-center gap-2 text-[13px] text-fg-2" role="status">
            <CheckCircle2 className="size-4 text-end" aria-hidden="true" />
            {t('empty.none')}
          </p>
        )
      ) : groups.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<CheckCircle2 />}
            title={t('empty.filtered')}
            description={onlyFixable ? t('empty.noFixable') : t('empty.otherLevel')}
          />
        </Card>
      ) : (
        groups.map(group => {
          const fixable = group.items.filter(d => fixesOf(d).length > 0);
          const canFixAll = group.kind === 'code' && FIX_ALL_CODES.has(group.key) && fixable.length > 1;
          return (
            <section
              key={group.key}
              aria-label={t('group.label', { kind: t(KIND_LABEL[group.kind]), name: group.title })}
            >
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
                      {group.count.error > 0 && (
                        <Badge tone="error">{common('count.errors', { count: group.count.error })}</Badge>
                      )}
                      {group.count.warning > 0 && (
                        <Badge tone="warning">{common('count.warnings', { count: group.count.warning })}</Badge>
                      )}
                      {group.count.info > 0 && (
                        <Badge tone="info">{t('badge.info', { count: group.count.info })}</Badge>
                      )}
                      {canFixAll && (
                        <Button size="sm" icon={<Wand2 />} onClick={() => fixKind(group.key, fixable)}>
                          {t('fixAllKind', { count: fixable.length })}
                        </Button>
                      )}
                    </>
                  }
                />
                {group.parts.map(({ title, link, items }) => (
                  <section key={title ?? '-'} className="border-t border-line">
                    {(title || group.parts.length > 1) && (
                      // The link is a 24 px target (WCAG 2.5.8): the header keeps its height with less padding.
                      <h3 className="flex items-center gap-2 bg-tile/40 px-4 py-px text-2xs font-medium text-fg-3">
                        {link ? (
                          <a
                            href={paths.chain(link)}
                            className="inline-flex min-h-[24px] items-center font-semibold text-fg-2 hover:text-fg"
                          >
                            {title}
                          </a>
                        ) : (
                          (title ?? t('group.file'))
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
