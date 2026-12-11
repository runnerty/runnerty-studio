import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Binoculars,
  CalendarClock,
  ChevronsUpDown,
  Copy,
  DatabaseZap,
  FlaskConical,
  FolderTree,
  KeyRound,
  LayoutGrid,
  Monitor,
  Moon,
  Network,
  Package,
  Play,
  Plus,
  Search,
  Settings2,
  Sun,
  TriangleAlert,
  Workflow
} from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Input,
  Kbd,
  SegmentedControl,
  Skeleton,
  StatusDot,
  Tooltip,
  cn,
  toast
} from '../ui/index.ts';
import type { DotStatus } from '../ui/index.ts';
import { useProject } from '../client/queries.ts';
import { useDocuments } from '../store/documents.ts';
import { useDiagnostics } from '../store/project.ts';
import { ChainActionsButton, ChainContextMenu, openCreateChain } from '../features/chain-actions/index.ts';
import { useChainList } from '../features/chains/model.ts';
import type { ChainListItem } from '../features/chains/model.ts';
import { paths, useRoute } from './router.ts';
import type { Route } from './router.ts';
import { useCommandPalette } from './CommandPalette.tsx';
import { THEME_LABEL, useTheme } from '../lib/theme.ts';
import type { ThemeSetting } from '../lib/theme.ts';
import { useFailedCount } from '../features/tests/index.ts';

function NavItem({
  href,
  icon,
  label,
  active,
  trailing,
  disabled
}: {
  href: string;
  icon: ReactNode;
  label: string;
  active: boolean;
  trailing?: ReactNode;
  disabled?: boolean;
}) {
  const classes = cn(
    'group flex h-8 items-center gap-2.5 rounded-control px-2.5 text-[13px] transition-colors duration-(--rs-fast) [&_svg]:size-4 [&_svg]:shrink-0',
    active
      ? 'bg-pill font-medium text-on-light shadow-pill'
      : disabled
        ? 'text-fg-4'
        : 'text-fg-2 hover:bg-tile hover:text-fg'
  );
  if (disabled) {
    return (
      <li>
        <span className={classes} aria-disabled="true">
          {icon}
          <span className="flex-1 truncate">{label}</span>
          {trailing}
        </span>
      </li>
    );
  }
  return (
    <li>
      <a href={href} aria-current={active ? 'page' : undefined} className={classes}>
        <span className={cn('flex', active ? 'text-on-light' : 'text-fg-3 group-hover:text-fg-2')}>{icon}</span>
        <span className="flex-1 truncate">{label}</span>
        {trailing}
      </a>
    </li>
  );
}

function SectionHeading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-1 flex h-5 items-center justify-between pl-2.5 pr-1">
      <h2 className="text-2xs font-medium text-fg-3">{children}</h2>
      {action}
    </div>
  );
}

function sectionOf(route: Route): string {
  switch (route.name) {
    case 'chain':
      return 'chains';
    case 'run':
      return 'runs';
    case 'firing':
      return 'scheduler';
    default:
      return route.name;
  }
}

function Workspace() {
  const project = useProject();
  const data = project.data;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-12 w-full items-center gap-2.5 rounded-card border border-line bg-tile px-2 text-left transition-colors hover:bg-tile-hover data-[state=open]:bg-tile-hover"
        >
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent text-[13px] font-bold text-accent-fg shadow-[var(--rs-accent-inset)]"
          >
            R
          </span>
          <span className="min-w-0 flex-1">
            {data ? (
              <>
                <span className="block truncate text-[13px] font-semibold text-fg">{data.name}</span>
                <span className="block truncate text-2xs text-fg-3">runnerty {data.engine.version}</span>
              </>
            ) : (
              <>
                <Skeleton className="h-3 w-28" />
                <Skeleton className="mt-1.5 h-2.5 w-20" />
              </>
            )}
          </span>
          <ChevronsUpDown className="size-3.5 shrink-0 text-fg-3" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-[228px]">
        <DropdownMenuLabel>Project folder</DropdownMenuLabel>
        <p className="break-all px-2 pb-2 font-mono text-[11px] text-fg-2">{data?.root}</p>
        <DropdownMenuItem
          icon={<Copy />}
          onSelect={() => {
            if (data)
              void navigator.clipboard
                ?.writeText(data.root)
                .then(() => toast({ title: 'Path copied', duration: 1500 }));
          }}
        >
          Copy path
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SearchButton() {
  const open = useCommandPalette(s => s.setOpen);
  return (
    <button
      type="button"
      onClick={() => open(true)}
      className="flex h-8 w-full items-center gap-2 rounded-control border border-line bg-tile px-2.5 text-[13px] text-fg-3 transition-colors hover:border-line-strong hover:text-fg-2"
    >
      <Search className="size-3.5" />
      <span className="flex-1 text-left">Search</span>
      <Kbd keys="mod+k" />
    </button>
  );
}

function chainStatus(
  state: ChainListItem['fileState'],
  problems: { error: number; warning: number } | undefined,
  parseError: boolean
): DotStatus {
  if (parseError || problems?.error) return 'error';
  if (problems?.warning) return 'warning';
  if (state !== 'clean') return 'dirty';
  return 'neutral';
}

/** Above this many chains the list gets a filter. */
const FILTER_FROM = 8;

function ChainLink({ item, active }: { item: ChainListItem; active: boolean }) {
  const { chain, problems: p, fileState: state } = item;
  const dot = chainStatus(state, p, Boolean(chain.parseError));
  const label = [
    state === 'new' && 'new, not saved yet',
    state === 'modified' && 'unsaved changes',
    p?.error && `${p.error} errors`,
    p?.warning && `${p.warning} warnings`,
    chain.parseError && 'invalid JSON'
  ]
    .filter(Boolean)
    .join(', ');
  return (
    <li className="group/item relative">
      <ChainContextMenu chainId={chain.id}>
        <a
          href={paths.chain(chain.id)}
          aria-current={active ? 'page' : undefined}
          title={chain.name ? `${chain.id} — ${chain.name}` : chain.id}
          className={cn(
            'group flex h-[30px] items-center gap-2.5 rounded-control px-2.5 text-[12.5px] transition-colors',
            active ? 'bg-pill font-medium text-on-light' : 'text-fg-2 hover:bg-tile hover:text-fg'
          )}
        >
          <span className="flex w-4 justify-center">
            <StatusDot
              status={dot}
              label={null}
              className={cn(
                dot === 'neutral' && (active ? 'bg-on-light/25' : 'bg-fg-4'),
                dot === 'dirty' && active && 'bg-on-light'
              )}
            />
          </span>
          <span className="min-w-0 flex-1 truncate">{chain.id}</span>
          {label && <span className="sr-only">({label})</span>}
          {state === 'new' ? (
            <span
              aria-hidden="true"
              className={cn(
                'rounded-[4px] px-1 text-[10px] font-medium leading-4 group-hover/item:invisible group-focus-within/item:invisible',
                active ? 'bg-on-light/10 text-on-light/70' : 'bg-accent-soft text-accent-text'
              )}
            >
              new
            </span>
          ) : (
            <span
              className={cn(
                'text-2xs group-hover/item:invisible group-focus-within/item:invisible',
                active ? 'text-on-light/55' : 'text-fg-4 group-hover:text-fg-3'
              )}
            >
              {item.start}
            </span>
          )}
        </a>
      </ChainContextMenu>
      <span
        className={cn(
          'absolute right-1 top-1/2 flex -translate-y-1/2 opacity-0 transition-opacity',
          'group-hover/item:opacity-100 group-focus-within/item:opacity-100 has-[[data-state=open]]:opacity-100'
        )}
      >
        <ChainActionsButton
          chainId={chain.id}
          size="xs"
          className={active ? 'text-on-light/60 hover:bg-on-light/10 hover:text-on-light' : undefined}
        />
      </span>
    </li>
  );
}

function ChainList({ route }: { route: Route }) {
  const items = useChainList();
  const status = useDocuments(s => s.status);
  const [query, setQuery] = useState('');
  if (status !== 'ready') {
    return (
      <div className="flex flex-col gap-2 px-2.5 py-1" aria-hidden="true">
        {[70, 85, 60, 78].map(w => (
          <Skeleton key={w} className="h-3.5" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  }
  if (!items.length)
    return (
      <p className="px-2.5 text-2xs text-fg-3">
        No chains in the plan.{' '}
        <button type="button" className="text-fg-2 underline underline-offset-2" onClick={() => void openCreateChain()}>
          Create one
        </button>
      </p>
    );
  const q = query.trim().toLowerCase();
  const shown = q
    ? items.filter(i => i.chain.id.toLowerCase().includes(q) || i.chain.name?.toLowerCase().includes(q))
    : items;
  const grouped = items.some(i => i.namespace);
  const groups = grouped
    ? [...new Set(shown.map(i => i.namespace ?? ''))]
        .sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
        .map(name => ({ name, items: shown.filter(i => (i.namespace ?? '') === name) }))
    : [{ name: '', items: shown }];
  const isActive = (id: string) => route.name === 'chain' && route.id === id;
  return (
    <div className="flex flex-col gap-1.5">
      {items.length > FILTER_FROM && (
        <Input
          size="sm"
          icon={<Search />}
          placeholder="Filter chains"
          aria-label="Filter the chains of the sidebar"
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.key === 'Escape' && setQuery('')}
          className="mx-0.5 mb-0.5"
        />
      )}
      {shown.length === 0 && <p className="px-2.5 text-2xs text-fg-3">No chain matches “{query}”.</p>}
      {groups.map(group => (
        <div key={group.name || '-'} className="flex flex-col gap-px">
          {grouped && (
            <h3 className="flex items-center gap-1.5 px-2.5 pt-1 pb-0.5 text-[10.5px] font-medium text-fg-4">
              <FolderTree className="size-3" aria-hidden="true" />
              {group.name || 'No namespace'}
            </h3>
          )}
          <ul className="flex flex-col gap-px" aria-label={grouped ? `Namespace ${group.name || 'none'}` : undefined}>
            {group.items.map(item => (
              <ChainLink key={`${item.chain.fileId}:${item.chain.id}`} item={item} active={isActive(item.chain.id)} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

const THEME_ICON: Record<ThemeSetting, ReactNode> = { system: <Monitor />, light: <Sun />, dark: <Moon /> };

/** System / Light / Dark, at the foot of the sidebar. */
function ThemeControl() {
  const setting = useTheme(s => s.setting);
  const setTheme = useTheme(s => s.setTheme);
  return (
    <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
      <span className="text-2xs text-fg-3">Theme</span>
      <SegmentedControl
        label="Theme"
        size="sm"
        value={setting}
        onValueChange={setTheme}
        options={(['system', 'light', 'dark'] as const).map(value => ({
          value,
          label: THEME_ICON[value],
          ariaLabel: THEME_LABEL[value]
        }))}
        className="[&>button]:h-5 [&>button]:px-2"
      />
    </div>
  );
}

function EngineBlock() {
  const project = useProject();
  const data = project.data;
  return (
    <div className="rounded-card border border-line bg-tile px-3 py-2.5">
      {data ? (
        <>
          <div className="flex items-center gap-2">
            <StatusDot status={data.engine.tested ? 'end' : 'warning'} label={null} />
            <span className="flex-1 truncate text-xs font-medium text-fg">Engine {data.engine.version}</span>
          </div>
          <p className="mt-0.5 pl-[15px] text-2xs text-fg-3">
            Node {data.node} · Studio {data.studio}
          </p>
          {!data.engine.tested && (
            <Tooltip
              content={`The Studio was tested with runnerty ${data.engine.testedVersion}. Newer versions should work; report anything odd.`}
              side="right"
            >
              <p
                tabIndex={0}
                className="mt-1.5 rounded-[5px] bg-warning-soft px-1.5 py-1 text-2xs leading-4 text-warning"
              >
                Newer than the tested {data.engine.testedVersion}
              </p>
            </Tooltip>
          )}
        </>
      ) : project.isError ? (
        <p className="text-2xs text-fg-3">Engine information is not available.</p>
      ) : (
        <>
          <Skeleton className="h-3 w-32" />
          <Skeleton className="mt-1.5 h-2.5 w-24" />
        </>
      )}
      <ThemeControl />
    </div>
  );
}

export function Sidebar() {
  const route = useRoute();
  const section = sectionOf(route);
  const diagnostics = useDiagnostics();
  const errors = diagnostics.filter(d => d.level === 'error').length;
  const total = diagnostics.length;
  const failedTests = useFailedCount();
  return (
    <aside aria-label="Studio" className="flex h-full w-(--rs-sidebar-width) shrink-0 flex-col gap-3 py-2 pl-2 pr-1.5">
      <Workspace />
      <SearchButton />
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pt-1">
        <ul className="flex flex-col gap-0.5">
          <NavItem href={paths.overview()} icon={<LayoutGrid />} label="Overview" active={section === 'overview'} />
          <NavItem href={paths.chains()} icon={<Workflow />} label="Chains" active={section === 'chains'} />
          <NavItem href={paths.map()} icon={<Network />} label="Map" active={section === 'map'} />
          <NavItem
            href={paths.schedules()}
            icon={<CalendarClock />}
            label="Schedules"
            active={section === 'schedules'}
          />
          <NavItem href={paths.scheduler()} icon={<DatabaseZap />} label="Scheduler" active={section === 'scheduler'} />
          <NavItem href={paths.runs()} icon={<Play />} label="Runs" active={section === 'runs'} />
          <NavItem href={paths.watch()} icon={<Binoculars />} label="Watch" active={section === 'watch'} />
          <NavItem
            href={paths.tests()}
            icon={<FlaskConical />}
            label="Tests"
            active={section === 'tests'}
            trailing={
              failedTests > 0 ? (
                <span
                  className={cn(
                    'tabular min-w-5 rounded-full px-1.5 text-center text-[10.5px] font-semibold leading-[18px]',
                    section === 'tests' ? 'bg-on-light/10 text-on-light' : 'bg-error-soft text-error'
                  )}
                  aria-label={`${failedTests} failed tests`}
                >
                  {failedTests}
                </span>
              ) : undefined
            }
          />
        </ul>
        <div>
          <SectionHeading
            action={
              <button
                type="button"
                aria-label="New chain"
                title="New chain"
                onClick={() => void openCreateChain()}
                className="flex size-5 items-center justify-center rounded-[5px] text-fg-3 transition-colors hover:bg-tile-hover hover:text-fg"
              >
                <Plus className="size-3.5" />
              </button>
            }
          >
            Chains
          </SectionHeading>
          <ChainList route={route} />
        </div>
        <div>
          <SectionHeading>Project</SectionHeading>
          <ul className="flex flex-col gap-0.5">
            <NavItem href={paths.config()} icon={<Settings2 />} label="Config" active={section === 'config'} />
            <NavItem href={paths.modules()} icon={<Package />} label="Modules" active={section === 'modules'} />
            <NavItem
              href={paths.environment()}
              icon={<KeyRound />}
              label="Environment"
              active={section === 'environment'}
            />
            <NavItem
              href={paths.problems()}
              icon={<TriangleAlert />}
              label="Problems"
              active={section === 'problems'}
              trailing={
                total > 0 ? (
                  <span
                    className={cn(
                      'tabular min-w-5 rounded-full px-1.5 text-center text-[10.5px] font-semibold leading-[18px]',
                      section === 'problems'
                        ? 'bg-on-light/10 text-on-light'
                        : errors
                          ? 'bg-error-soft text-error'
                          : 'bg-tile-hover text-fg-2'
                    )}
                    aria-label={`${total} problems`}
                  >
                    {total}
                  </span>
                ) : undefined
              }
            />
          </ul>
        </div>
      </nav>
      <EngineBlock />
    </aside>
  );
}
