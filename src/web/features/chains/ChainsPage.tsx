import { useMemo, useState } from 'react';
import { Plus, Search, TriangleAlert, Workflow } from 'lucide-react';
import { useT } from '../../i18n/index.ts';
import { Button, Card, Chip, EmptyState, Input, Select, Skeleton } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { useDocuments } from '../../store/documents.ts';
import { openCreateChain } from '../chain-actions/index.ts';
import { ChainsTable } from './ChainsTable.tsx';
import { useChainRows } from './model.ts';
import type { ChainRow, StartKind } from './model.ts';

type StartFilter = 'all' | StartKind;

const startFilters = [
  { id: 'all', label: 'start.all' },
  { id: 'schedule', label: 'start.schedule' },
  { id: 'webhook', label: 'start.webhook' },
  { id: 'after', label: 'start.after' },
  { id: 'manual', label: 'start.manual' },
  { id: 'trigger', label: 'start.trigger' }
] as const satisfies { id: StartFilter; label: string }[];

/** Whether a chain starts that way (any of its starts; no start at all is "on demand"). */
function startsAs(row: ChainRow, kind: StartFilter): boolean {
  if (kind === 'all') return true;
  if (kind === 'manual') return row.starts.length === 0 || row.starts.every(s => s.kind === 'manual');
  return row.starts.some(s => s.kind === kind);
}

const hasProblems = (r: ChainRow) => Boolean(r.problems?.error || r.problems?.warning || r.chain.parseError);

const ANY = '__any__';
const NONE = '__none__';

export function ChainsPage() {
  const t = useT('chains');
  const common = useT('common');
  const status = useDocuments(s => s.status);
  const loadError = useDocuments(s => s.loadError);
  const { rows, loading } = useChainRows(20);
  const [start, setStart] = useState<StartFilter>('all');
  const [queue, setQueue] = useState(ANY);
  const [namespace, setNamespace] = useState(ANY);
  const [problemsOnly, setProblemsOnly] = useState(false);
  const [unsavedOnly, setUnsavedOnly] = useState(false);
  const [query, setQuery] = useState('');

  const queues = useMemo(() => [...new Set(rows.map(r => r.chain.queue).filter(Boolean) as string[])].sort(), [rows]);
  const namespaces = useMemo(() => [...new Set(rows.map(r => r.namespace).filter(Boolean) as string[])].sort(), [rows]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      r =>
        startsAs(r, start) &&
        (queue === ANY || (queue === NONE ? !r.chain.queue : r.chain.queue === queue)) &&
        (namespace === ANY || (namespace === NONE ? !r.namespace : r.namespace === namespace)) &&
        (!problemsOnly || hasProblems(r)) &&
        (!unsavedOnly || r.dirty) &&
        (!q || r.chain.id.toLowerCase().includes(q) || r.chain.name?.toLowerCase().includes(q))
    );
  }, [rows, start, queue, namespace, problemsOnly, unsavedOnly, query]);

  const filtered = start !== 'all' || queue !== ANY || namespace !== ANY || problemsOnly || unsavedOnly || query !== '';
  const reset = () => {
    setStart('all');
    setQueue(ANY);
    setNamespace(ANY);
    setProblemsOnly(false);
    setUnsavedOnly(false);
    setQuery('');
  };

  const count = (test: (r: ChainRow) => boolean) => rows.filter(test).length;
  const problemCount = count(hasProblems);
  const unsavedCount = count(r => r.dirty);

  return (
    <Page>
      <PageHeader
        title={t('list.title')}
        toolbar={
          <>
            {startFilters
              .map(f => ({ ...f, count: count(r => startsAs(r, f.id)) }))
              // A way of starting no chain has, is not a filter worth a chip (unless it is the one chosen).
              .filter(f => f.id === 'all' || f.count > 0 || start === f.id)
              .map(f => (
                <Chip key={f.id} selected={start === f.id} onSelectedChange={() => setStart(f.id)} count={f.count}>
                  {t(f.label)}
                </Chip>
              ))}
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('list.moreFilters')}>
              {(problemCount > 0 || problemsOnly) && (
                <Chip selected={problemsOnly} onSelectedChange={setProblemsOnly} count={problemCount}>
                  {t('list.withProblems')}
                </Chip>
              )}
              {(unsavedCount > 0 || unsavedOnly) && (
                <Chip selected={unsavedOnly} onSelectedChange={setUnsavedOnly} count={unsavedCount}>
                  {t('list.unsaved')}
                </Chip>
              )}
              {queues.length > 0 && (
                <Select
                  size="sm"
                  label={t('list.queue')}
                  value={queue}
                  onValueChange={setQueue}
                  className="w-40"
                  options={[
                    { value: ANY, label: t('list.anyQueue') },
                    ...queues.map(name => ({
                      value: name,
                      label: <span className="font-mono">{name}</span>,
                      hint: count(r => r.chain.queue === name)
                    })),
                    { value: NONE, label: t('list.noQueue'), hint: count(r => !r.chain.queue) }
                  ]}
                />
              )}
              {namespaces.length > 0 && (
                <Select
                  size="sm"
                  label={t('list.namespace')}
                  value={namespace}
                  onValueChange={setNamespace}
                  className="w-44"
                  options={[
                    { value: ANY, label: t('list.anyNamespace') },
                    ...namespaces.map(name => ({
                      value: name,
                      label: <span className="font-mono">{name}</span>,
                      hint: count(r => r.namespace === name)
                    })),
                    { value: NONE, label: t('list.noNamespace'), hint: count(r => !r.namespace) }
                  ]}
                />
              )}
              {filtered && (
                <Button size="sm" variant="subtle" onClick={reset}>
                  {common('action.clear')}
                </Button>
              )}
              {/* (always mounted, so that a screen reader says the count when a filter starts) */}
              <span className="text-2xs text-fg-3" role="status">
                {filtered ? t('list.shown', { shown: visible.length, count: rows.length }) : ''}
              </span>
            </div>
          </>
        }
        actions={
          <>
            <Input
              icon={<Search />}
              placeholder={t('list.filter')}
              aria-label={t('list.filter')}
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="w-56"
              onKeyDown={e => e.key === 'Escape' && setQuery('')}
            />
            <Button variant="primary" icon={<Plus />} onClick={() => void openCreateChain()}>
              {t('list.newChain')}
            </Button>
          </>
        }
      />
      <Card>
        {status === 'error' ? (
          <EmptyState tone="error" icon={<TriangleAlert />} title={t('list.loadError')} description={loadError} />
        ) : status !== 'ready' ? (
          <div className="flex flex-col gap-3 p-4">
            {[0, 1, 2, 3, 4, 5].map(i => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : visible.length ? (
          <ChainsTable rows={visible} loading={loading} actions />
        ) : (
          <EmptyState
            compact
            icon={<Workflow />}
            title={rows.length ? t('list.noMatch') : t('list.none')}
            actions={
              rows.length ? (
                filtered ? (
                  <Button onClick={reset}>{t('list.clearFilters')}</Button>
                ) : undefined
              ) : (
                <Button icon={<Plus />} onClick={() => void openCreateChain()}>
                  {t('list.newChain')}
                </Button>
              )
            }
          />
        )}
      </Card>
    </Page>
  );
}
