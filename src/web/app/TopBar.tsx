import { Check, RefreshCw, WifiOff } from 'lucide-react';
import { Breadcrumbs, Button, Kbd, Spinner, Tooltip, cn } from '../ui/index.ts';
import type { Crumb } from '../ui/index.ts';
import { useProject } from '../client/queries.ts';
import { useConnection } from '../client/connection.ts';
import { reconnectNow } from '../client/events.ts';
import { useDirtyCount, useDocuments } from '../store/documents.ts';
import { paths, useRoute } from './router.ts';
import type { Route } from './router.ts';

const titles: Partial<Record<Route['name'], string>> = {
  overview: 'Overview',
  chains: 'Chains',
  schedules: 'Schedules',
  runs: 'Runs',
  config: 'Config',
  modules: 'Modules',
  environment: 'Environment',
  problems: 'Problems',
  kit: 'Component kit',
  'not-found': 'Not found'
};

function crumbs(route: Route, project: string): Crumb[] {
  const root: Crumb = { label: project, href: paths.overview() };
  if (route.name === 'chain') return [root, { label: 'Chains', href: paths.chains() }, { label: route.id }];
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

function SaveState() {
  const dirty = useDirtyCount();
  const saving = useDocuments(s => s.saving);
  const conflicts = useDocuments(s => Object.keys(s.conflicts).length);
  const validating = useDocuments(s => s.validation.status === 'pending');
  const ready = useDocuments(s => s.status === 'ready');
  const save = useDocuments(s => s.save);
  if (!ready) return null;
  return (
    <div className="flex items-center gap-3">
      {validating && (
        <span className="flex items-center gap-1.5 text-2xs text-fg-3" role="status">
          <Spinner className="size-3" />
          Checking
        </span>
      )}
      {conflicts > 0 && (
        <span className="text-2xs font-medium text-warning" role="status">
          {conflicts === 1 ? '1 conflict' : `${conflicts} conflicts`}
        </span>
      )}
      {dirty === 0 ? (
        <span className="flex items-center gap-1.5 text-xs text-fg-3" role="status">
          <Check className="size-3.5" aria-hidden="true" />
          All saved
        </span>
      ) : (
        <>
          <span className="flex items-center gap-2 text-xs text-fg-2" role="status">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-fg" />
            {dirty === 1 ? '1 unsaved file' : `${dirty} unsaved files`}
          </span>
          <Tooltip content="Save every changed file" keys="mod+s">
            <Button
              size="sm"
              onClick={() => void save()}
              loading={saving}
              trailing={<Kbd keys="mod+s" className="ml-0.5" />}
            >
              Save
            </Button>
          </Tooltip>
        </>
      )}
    </div>
  );
}

export function TopBar() {
  const route = useRoute();
  const project = useProject();
  return (
    <div className={cn('flex h-(--rs-topbar-height) shrink-0 items-center gap-4 border-b border-line px-5')}>
      <Breadcrumbs items={crumbs(route, project.data?.name ?? 'Project')} className="flex-1" />
      <ConnectionState />
      <SaveState />
    </div>
  );
}
