import { useMemo, useState } from 'react';
import { Plus, Search, TriangleAlert, Workflow } from 'lucide-react';
import { Button, Card, Chip, EmptyState, Input, Select, Skeleton } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { useDocuments } from '../../store/documents.ts';
import { openCreateChain } from '../chain-actions/index.ts';
import { ChainsTable } from './ChainsTable.tsx';
import { useChainRows } from './model.ts';
import type { ChainRow, StartKind } from './model.ts';

type StartFilter = 'all' | StartKind;

const startFilters: { id: StartFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'schedule', label: 'Scheduled' },
  { id: 'webhook', label: 'Webhook' },
  { id: 'after', label: 'After a chain' },
  { id: 'manual', label: 'On demand' },
  { id: 'trigger', label: 'Other trigger' }
];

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

  return (
    <Page>
      <PageHeader
        title="Chains"
        description="Every chain of the plan: how it starts, when it runs next and whether it needs attention."
        toolbar={
          <>
            {startFilters
              .filter(f => f.id !== 'trigger' || rows.some(r => startsAs(r, 'trigger')))
              .map(f => (
                <Chip
                  key={f.id}
                  selected={start === f.id}
                  onSelectedChange={() => setStart(f.id)}
                  count={rows.filter(r => startsAs(r, f.id)).length}
                >
                  {f.label}
                </Chip>
              ))}
          </>
        }
        actions={
          <>
            <Input
              icon={<Search />}
              placeholder="Filter chains"
              aria-label="Filter chains"
              value={query}
              onChange={e => setQuery(e.target.value)}
              className="w-56"
              onKeyDown={e => e.key === 'Escape' && setQuery('')}
            />
            <Button variant="primary" icon={<Plus />} onClick={() => void openCreateChain()}>
              New chain
            </Button>
          </>
        }
      />
      <div className="-mt-2 flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="More filters">
          <Chip selected={problemsOnly} onSelectedChange={setProblemsOnly} count={rows.filter(hasProblems).length}>
            With problems
          </Chip>
          <Chip selected={unsavedOnly} onSelectedChange={setUnsavedOnly} count={rows.filter(r => r.dirty).length}>
            Unsaved
          </Chip>
          {queues.length > 0 && (
            <Select
              size="sm"
              label="Queue"
              value={queue}
              onValueChange={setQueue}
              className="w-40"
              options={[
                { value: ANY, label: 'Any queue' },
                ...queues.map(name => ({
                  value: name,
                  label: <span className="font-mono">{name}</span>,
                  hint: rows.filter(r => r.chain.queue === name).length
                })),
                { value: NONE, label: 'No queue', hint: rows.filter(r => !r.chain.queue).length }
              ]}
            />
          )}
          {namespaces.length > 0 && (
            <Select
              size="sm"
              label="Namespace"
              value={namespace}
              onValueChange={setNamespace}
              className="w-44"
              options={[
                { value: ANY, label: 'Any namespace' },
                ...namespaces.map(name => ({
                  value: name,
                  label: <span className="font-mono">{name}</span>,
                  hint: rows.filter(r => r.namespace === name).length
                })),
                { value: NONE, label: 'No namespace', hint: rows.filter(r => !r.namespace).length }
              ]}
            />
          )}
          {filtered && (
            <Button size="sm" variant="subtle" onClick={reset}>
              Clear
            </Button>
          )}
          <span className="ml-auto text-2xs text-fg-3">
            {visible.length === rows.length ? `${rows.length} chains` : `${visible.length} of ${rows.length} chains`}
          </span>
        </div>
        <Card>
          {status === 'error' ? (
            <EmptyState
              tone="error"
              icon={<TriangleAlert />}
              title="The project files could not be read"
              description={loadError}
            />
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
              title={rows.length ? 'No chain matches' : 'No chains'}
              description={rows.length ? 'Change the filters or the text.' : 'The plan has no chains yet.'}
              actions={
                rows.length ? (
                  filtered ? (
                    <Button onClick={reset}>Clear the filters</Button>
                  ) : undefined
                ) : (
                  <Button variant="primary" icon={<Plus />} onClick={() => void openCreateChain()}>
                    New chain
                  </Button>
                )
              }
            />
          )}
        </Card>
      </div>
    </Page>
  );
}
