import { useMemo, useState } from 'react';
import { Search, TriangleAlert, Workflow } from 'lucide-react';
import { Card, Chip, EmptyState, Input, Skeleton } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { useDocuments } from '../../store/documents.ts';
import { ChainsTable } from './ChainsTable.tsx';
import { useChainRows } from './model.ts';
import type { ChainRow } from './model.ts';

type Filter = 'all' | 'schedule' | 'webhook' | 'manual' | 'problems' | 'unsaved';

const filters: { id: Filter; label: string; test: (r: ChainRow) => boolean }[] = [
  { id: 'all', label: 'All', test: () => true },
  { id: 'schedule', label: 'Scheduled', test: r => r.primaryStart === 'schedule' },
  { id: 'webhook', label: 'Webhook', test: r => r.primaryStart === 'webhook' },
  { id: 'manual', label: 'On demand', test: r => r.primaryStart === 'manual' || r.primaryStart === 'after' },
  {
    id: 'problems',
    label: 'With problems',
    test: r => Boolean(r.problems?.error || r.problems?.warning || r.chain.parseError)
  },
  { id: 'unsaved', label: 'Unsaved', test: r => r.dirty }
];

export function ChainsPage() {
  const status = useDocuments(s => s.status);
  const loadError = useDocuments(s => s.loadError);
  const { rows, loading } = useChainRows(20);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const visible = useMemo(() => {
    const test = filters.find(f => f.id === filter)!.test;
    const q = query.trim().toLowerCase();
    return rows.filter(
      r => test(r) && (!q || r.chain.id.toLowerCase().includes(q) || r.chain.name?.toLowerCase().includes(q))
    );
  }, [rows, filter, query]);

  return (
    <Page>
      <PageHeader
        title="Chains"
        description="Every chain of the plan: how it starts, when it runs next and whether it needs attention."
        toolbar={filters.map(f => (
          <Chip
            key={f.id}
            selected={filter === f.id}
            onSelectedChange={() => setFilter(f.id)}
            count={rows.filter(f.test).length}
          >
            {f.label}
          </Chip>
        ))}
        actions={
          <Input
            icon={<Search />}
            placeholder="Filter chains"
            aria-label="Filter chains"
            value={query}
            onChange={e => setQuery(e.target.value)}
            className="w-60"
            onKeyDown={e => e.key === 'Escape' && setQuery('')}
          />
        }
      />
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
          <ChainsTable rows={visible} loading={loading} />
        ) : (
          <EmptyState
            compact
            icon={<Workflow />}
            title={rows.length ? 'No chain matches' : 'No chains'}
            description={rows.length ? 'Change the filter or the text.' : 'The plan has no chains yet.'}
          />
        )}
      </Card>
    </Page>
  );
}
