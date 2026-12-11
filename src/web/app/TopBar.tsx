import { Check, ChevronDown, RefreshCw, WifiOff } from 'lucide-react';
import { Popover } from 'radix-ui';
import { Breadcrumbs, Button, Kbd, Spinner, Tooltip, cn } from '../ui/index.ts';
import type { Crumb } from '../ui/index.ts';
import { useProject } from '../client/queries.ts';
import { useConnection } from '../client/connection.ts';
import { reconnectNow } from '../client/events.ts';
import { useDirtyCount, useDocuments, usePendingFiles } from '../store/documents.ts';
import { ConflictBanner } from './ConflictBanner.tsx';
import { PendingFileList, pendingSummary } from './SaveReviewDialog.tsx';
import { paths, useRoute } from './router.ts';
import type { Route } from './router.ts';
import { useTestCrumb } from '../features/tests/index.ts';

const titles: Partial<Record<Route['name'], string>> = {
  overview: 'Overview',
  chains: 'Chains',
  map: 'Map',
  schedules: 'Schedules',
  scheduler: 'Scheduler',
  watch: 'Watch',
  tests: 'Tests',
  runs: 'Runs',
  config: 'Config',
  modules: 'Modules',
  environment: 'Environment',
  problems: 'Problems',
  kit: 'Component kit',
  'not-found': 'Not found'
};

function crumbs(route: Route, project: string, testCase?: string): Crumb[] {
  const root: Crumb = { label: project, href: paths.overview() };
  if (route.name === 'tests' && route.file)
    return [
      root,
      { label: 'Tests', href: paths.tests() },
      { label: route.file, mono: true, href: paths.tests({ file: route.file, case: route.case }) },
      ...(testCase ? [{ label: testCase }] : [])
    ];
  if (route.name === 'chain') return [root, { label: 'Chains', href: paths.chains() }, { label: route.id }];
  if (route.name === 'firing')
    return [root, { label: 'Scheduler', href: paths.scheduler() }, { label: `#${route.id}`, mono: true }];
  if (route.name === 'run') return [root, { label: 'Runs', href: paths.runs() }, { label: route.id, mono: true }];
  return [root, { label: titles[route.name] ?? '' }];
}

function ConnectionState() {
  const events = useConnection(s => s.events);
  if (events !== 'disconnected') return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-full border border-[color-mix(in_srgb,var(--rs-warning)_35%,transparent)] bg-warning-soft py-0.5 pl-2 pr-1 text-2xs font-medium text-warning"
    >
      <WifiOff className="size-3" aria-hidden="true" />
      Disconnected: changes on disk are not seen
      <button
        type="button"
        onClick={reconnectNow}
        className="flex h-5 items-center gap-1 rounded-full px-1.5 text-warning hover:bg-warning-soft"
      >
        <RefreshCw className="size-3" aria-hidden="true" />
        Retry
      </button>
    </div>
  );
}

/**
 * The list of what is unsaved, opened from the unsaved count: every file with its state (modified, new, removed)
 * and a revert, and the conflicts of every file, also of files that no page shows.
 */
function UnsavedPopover() {
  const pending = usePendingFiles();
  const conflicts = useDocuments(s => s.conflicts);
  const conflictIds = Object.keys(conflicts);
  return (
    <Popover.Portal>
      <Popover.Content
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="rs-pop z-50 flex max-h-[min(70vh,560px)] w-[420px] flex-col gap-3 overflow-y-auto rounded-card border border-line-strong bg-raised p-3 shadow-float"
      >
        {conflictIds.length > 0 && (
          <section className="flex flex-col gap-2" aria-label="Conflicts">
            <h2 className="text-2xs font-medium text-warning">
              {conflictIds.length === 1 ? '1 conflict' : `${conflictIds.length} conflicts`} · resolve before saving
            </h2>
            {conflictIds.map(id => (
              <ConflictBanner key={id} fileId={id} compact />
            ))}
          </section>
        )}
        {pending.length > 0 ? (
          <section className="flex flex-col gap-1.5" aria-label="Unsaved files">
            <h2 className="text-2xs font-medium text-fg-3">{pendingSummary(pending)}</h2>
            <PendingFileList files={pending} revertable />
          </section>
        ) : (
          <p className="text-xs text-fg-3">Nothing unsaved.</p>
        )}
      </Popover.Content>
    </Popover.Portal>
  );
}

function SaveState() {
  const dirty = useDirtyCount();
  const pending = usePendingFiles();
  const saving = useDocuments(s => s.saving);
  const conflicts = useDocuments(s => Object.keys(s.conflicts).length);
  const validating = useDocuments(s => s.validation.status === 'pending');
  const ready = useDocuments(s => s.status === 'ready');
  const save = useDocuments(s => s.save);
  if (!ready) return null;
  const created = pending.filter(f => f.state === 'new').length;
  const removed = pending.filter(f => f.state === 'removed').length;
  return (
    <div className="flex items-center gap-3">
      {validating && (
        <span className="flex items-center gap-1.5 text-2xs text-fg-3" role="status">
          <Spinner className="size-3" />
          Checking
        </span>
      )}
      {dirty === 0 && conflicts === 0 ? (
        <span className="flex items-center gap-1.5 text-xs text-fg-3" role="status">
          <Check className="size-3.5" aria-hidden="true" />
          All saved
        </span>
      ) : (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={[
                conflicts > 0 && (conflicts === 1 ? '1 conflict' : `${conflicts} conflicts`),
                dirty > 0 && (dirty === 1 ? '1 unsaved file' : `${dirty} unsaved files`),
                created > 0 && `${created} new`,
                removed > 0 && `${removed} removed`
              ]
                .filter(Boolean)
                .join(', ')}
              className="flex h-7 items-center gap-2 rounded-control px-2 text-xs text-fg-2 hover:bg-tile hover:text-fg data-[state=open]:bg-tile data-[state=open]:text-fg"
            >
              {conflicts > 0 && (
                <span className="text-2xs font-medium text-warning">
                  {conflicts === 1 ? '1 conflict' : `${conflicts} conflicts`}
                </span>
              )}
              {dirty > 0 && (
                <span className="flex items-center gap-2" role="status">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-fg" />
                  {dirty === 1 ? '1 unsaved file' : `${dirty} unsaved files`}
                </span>
              )}
              {created > 0 && <span className="text-2xs font-medium text-end">+{created} new</span>}
              {removed > 0 && <span className="text-2xs font-medium text-error">−{removed} removed</span>}
              <ChevronDown className="size-3 text-fg-3" aria-hidden="true" />
            </button>
          </Popover.Trigger>
          <UnsavedPopover />
        </Popover.Root>
      )}
      {dirty > 0 && (
        <Tooltip content={tooltip(created, removed)} keys="mod+s">
          <Button
            size="sm"
            onClick={() => void save()}
            loading={saving}
            trailing={<Kbd keys="mod+s" className="ml-0.5" />}
          >
            Save
          </Button>
        </Tooltip>
      )}
    </div>
  );
}

function tooltip(created: number, removed: number): string {
  const parts = [
    created && `create ${created === 1 ? '1 file' : `${created} files`}`,
    removed && `remove ${removed === 1 ? '1 file' : `${removed} files`}`
  ].filter(Boolean);
  return parts.length ? `Save every changed file, ${parts.join(' and ')}` : 'Save every changed file';
}

export function TopBar() {
  const route = useRoute();
  const project = useProject();
  const testCase = useTestCrumb(
    route.name === 'tests' ? route.file : undefined,
    route.name === 'tests' ? route.case : undefined
  );
  return (
    <div className={cn('flex h-(--rs-topbar-height) shrink-0 items-center gap-4 border-b border-line px-5')}>
      <Breadcrumbs items={crumbs(route, project.data?.name ?? 'Project', testCase)} className="flex-1" />
      <ConnectionState />
      <SaveState />
    </div>
  );
}
