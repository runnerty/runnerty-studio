import { Check, ChevronDown, PanelLeftClose, PanelLeftOpen, RefreshCw, WifiOff } from 'lucide-react';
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
import { formatList, getT, useT } from '../i18n/index.ts';
import { SIDEBAR_ID, SIDEBAR_TOGGLE_ID, useSidebar } from '../lib/sidebar.ts';
import { keysOf } from './keymap.ts';

const titles = {
  overview: 'page.overview',
  chains: 'page.chains',
  map: 'page.map',
  schedules: 'page.schedules',
  scheduler: 'page.scheduler',
  watch: 'page.watch',
  tests: 'page.tests',
  runs: 'page.runs',
  config: 'page.config',
  modules: 'page.modules',
  environment: 'page.environment',
  problems: 'page.problems',
  kit: 'page.kit',
  'not-found': 'page.notFound'
} as const satisfies Partial<Record<Route['name'], string>>;

function crumbs(route: Route, project: string, testCase?: string): Crumb[] {
  const t = getT('app');
  const root: Crumb = { label: project, href: paths.overview() };
  if (route.name === 'tests' && route.file)
    return [
      root,
      { label: t('page.tests'), href: paths.tests() },
      { label: route.file, mono: true, href: paths.tests({ file: route.file, case: route.case }) },
      ...(testCase ? [{ label: testCase }] : [])
    ];
  if (route.name === 'chain') return [root, { label: t('page.chains'), href: paths.chains() }, { label: route.id }];
  if (route.name === 'firing')
    return [root, { label: t('page.scheduler'), href: paths.scheduler() }, { label: `#${route.id}`, mono: true }];
  if (route.name === 'run')
    return [root, { label: t('page.runs'), href: paths.runs() }, { label: route.id, mono: true }];
  const title = route.name in titles ? titles[route.name as keyof typeof titles] : undefined;
  return [root, { label: title ? t(title) : '' }];
}

function ConnectionState() {
  const events = useConnection(s => s.events);
  const t = useT('app');
  const common = useT('common');
  if (events !== 'disconnected') return null;
  return (
    <div
      role="status"
      className="flex items-center gap-2 rounded-full border border-[color-mix(in_srgb,var(--rs-warning)_35%,transparent)] bg-warning-soft py-0.5 pl-2 pr-1 text-2xs font-medium text-warning"
    >
      <WifiOff className="size-3" aria-hidden="true" />
      {t('topbar.disconnected')}
      <button
        type="button"
        onClick={reconnectNow}
        className="flex h-5 items-center gap-1 rounded-full px-1.5 text-warning hover:bg-warning-soft"
      >
        <RefreshCw className="size-3" aria-hidden="true" />
        {common('action.retry')}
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
  const t = useT('app');
  return (
    <Popover.Portal>
      <Popover.Content
        align="end"
        sideOffset={8}
        collisionPadding={12}
        className="rs-pop z-50 flex max-h-[min(70vh,560px)] w-[420px] flex-col gap-3 overflow-y-auto rounded-card border border-line-strong bg-raised p-3 shadow-float"
      >
        {conflictIds.length > 0 && (
          <section className="flex flex-col gap-2" aria-label={t('topbar.conflictsRegion')}>
            <h2 className="text-2xs font-medium text-warning">
              {t('topbar.resolveFirst', { conflicts: t('topbar.conflicts', { count: conflictIds.length }) })}
            </h2>
            {conflictIds.map(id => (
              <ConflictBanner key={id} fileId={id} compact />
            ))}
          </section>
        )}
        {pending.length > 0 ? (
          <section className="flex flex-col gap-1.5" aria-label={t('pending.label')}>
            <h2 className="text-2xs font-medium text-fg-3">{pendingSummary(pending)}</h2>
            <PendingFileList files={pending} revertable />
          </section>
        ) : (
          <p className="text-xs text-fg-3">{t('topbar.nothingUnsaved')}</p>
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
  const t = useT('app');
  const common = useT('common');
  if (!ready) return null;
  const created = pending.filter(f => f.state === 'new').length;
  const removed = pending.filter(f => f.state === 'removed').length;
  return (
    <div className="flex items-center gap-3">
      {validating && (
        <span className="flex items-center gap-1.5 text-2xs text-fg-3" role="status">
          <Spinner className="size-3" />
          {t('topbar.checking')}
        </span>
      )}
      {dirty === 0 && conflicts === 0 ? (
        <span className="flex items-center gap-1.5 text-xs text-fg-3" role="status">
          <Check className="size-3.5" aria-hidden="true" />
          {t('topbar.allSaved')}
        </span>
      ) : (
        <Popover.Root>
          <Popover.Trigger asChild>
            <button
              type="button"
              aria-label={[
                conflicts > 0 && t('topbar.conflicts', { count: conflicts }),
                dirty > 0 && t('topbar.unsavedFiles', { count: dirty }),
                created > 0 && t('topbar.newFiles', { count: created }),
                removed > 0 && t('topbar.removedFiles', { count: removed })
              ]
                .filter(Boolean)
                .join(', ')}
              className="flex h-7 items-center gap-2 rounded-control px-2 text-xs text-fg-2 hover:bg-tile hover:text-fg data-[state=open]:bg-tile data-[state=open]:text-fg"
            >
              {conflicts > 0 && (
                <span className="text-2xs font-medium text-warning">{t('topbar.conflicts', { count: conflicts })}</span>
              )}
              {dirty > 0 && (
                <span className="flex items-center gap-2" role="status">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-fg" />
                  {t('topbar.unsavedFiles', { count: dirty })}
                </span>
              )}
              {created > 0 && (
                <span className="text-2xs font-medium text-end">+{t('topbar.newFiles', { count: created })}</span>
              )}
              {removed > 0 && (
                <span className="text-2xs font-medium text-error">−{t('topbar.removedFiles', { count: removed })}</span>
              )}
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
            {common('action.save')}
          </Button>
        </Tooltip>
      )}
    </div>
  );
}

function tooltip(created: number, removed: number): string {
  const t = getT('app');
  const files = getT('common');
  const parts = [
    created ? t('topbar.saveHintCreate', { files: files('count.files', { count: created }) }) : '',
    removed ? t('topbar.saveHintRemove', { files: files('count.files', { count: removed }) }) : ''
  ].filter(Boolean);
  return parts.length ? t('topbar.saveHintWith', { parts: formatList(parts) }) : t('topbar.saveHint');
}

/** Shows or hides the sidebar (also ⌘B and the command palette). */
function SidebarToggle() {
  const open = useSidebar(s => s.open);
  const toggle = useSidebar(s => s.toggle);
  const t = useT('app');
  const label = open ? t('sidebar.hide') : t('sidebar.show');
  return (
    <Tooltip content={label} keys={keysOf('sidebar')} side="bottom">
      <button
        type="button"
        id={SIDEBAR_TOGGLE_ID}
        onClick={toggle}
        aria-label={label}
        aria-expanded={open}
        aria-controls={SIDEBAR_ID}
        className="-ml-2 flex size-7 shrink-0 items-center justify-center rounded-control text-fg-3 hover:bg-tile hover:text-fg [&_svg]:size-4"
      >
        {open ? <PanelLeftClose aria-hidden="true" /> : <PanelLeftOpen aria-hidden="true" />}
      </button>
    </Tooltip>
  );
}

export function TopBar() {
  const route = useRoute();
  const project = useProject();
  const t = useT('app');
  const testCase = useTestCrumb(
    route.name === 'tests' ? route.file : undefined,
    route.name === 'tests' ? route.case : undefined
  );
  return (
    <div className={cn('flex h-(--rs-topbar-height) shrink-0 items-center gap-4 border-b border-line px-5')}>
      <SidebarToggle />
      <Breadcrumbs items={crumbs(route, project.data?.name ?? t('topbar.project'), testCase)} className="flex-1" />
      <ConnectionState />
      <SaveState />
    </div>
  );
}
