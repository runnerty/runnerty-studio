import type { ReactNode } from 'react';
import {
  CalendarClock,
  ChevronsUpDown,
  Copy,
  FlaskConical,
  KeyRound,
  LayoutGrid,
  Package,
  Play,
  Search,
  Settings2,
  TriangleAlert,
  Workflow
} from 'lucide-react';
import {
  Badge,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
  Kbd,
  Skeleton,
  StatusDot,
  Tooltip,
  cn,
  toast
} from '../ui/index.ts';
import type { DotStatus } from '../ui/index.ts';
import { useProject } from '../client/queries.ts';
import { useDocuments } from '../store/documents.ts';
import { useChains, useDiagnostics, useProblemsByChain } from '../store/project.ts';
import { startWord } from '../lib/chains.ts';
import { paths, useRoute } from './router.ts';
import type { Route } from './router.ts';
import { useCommandPalette } from './CommandPalette.tsx';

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
      ? 'bg-pill font-medium text-on-light shadow-[0_1px_2px_rgba(0,0,0,0.5)]'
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

function SectionHeading({ children }: { children: ReactNode }) {
  return <h2 className="mb-1 px-2.5 text-2xs font-medium text-fg-3">{children}</h2>;
}

function sectionOf(route: Route): string {
  switch (route.name) {
    case 'chain':
      return 'chains';
    case 'run':
      return 'runs';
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
            className="flex size-8 shrink-0 items-center justify-center rounded-control bg-accent text-[13px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.25)]"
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
  dirty: boolean,
  problems: { error: number; warning: number } | undefined,
  parseError: boolean
): DotStatus {
  if (parseError || problems?.error) return 'error';
  if (problems?.warning) return 'warning';
  if (dirty) return 'dirty';
  return 'neutral';
}

function ChainList({ route }: { route: Route }) {
  const chains = useChains();
  const problems = useProblemsByChain();
  const drafts = useDocuments(s => s.drafts);
  const status = useDocuments(s => s.status);
  if (status !== 'ready') {
    return (
      <div className="flex flex-col gap-2 px-2.5 py-1" aria-hidden="true">
        {[70, 85, 60, 78].map(w => (
          <Skeleton key={w} className="h-3.5" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  }
  if (!chains.length) return <p className="px-2.5 text-2xs text-fg-3">No chains in the plan.</p>;
  return (
    <ul className="flex flex-col gap-px">
      {chains.map(chain => {
        const active = route.name === 'chain' && route.id === chain.id;
        const dirty = drafts[chain.fileId] !== undefined;
        const p = problems.get(chain.id);
        const dot = chainStatus(dirty, p, Boolean(chain.parseError));
        const label = [
          dirty && 'unsaved changes',
          p?.error && `${p.error} errors`,
          p?.warning && `${p.warning} warnings`,
          chain.parseError && 'invalid JSON'
        ]
          .filter(Boolean)
          .join(', ');
        return (
          <li key={`${chain.fileId}:${chain.id}`}>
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
                  label={label || null}
                  className={cn(
                    dot === 'neutral' && (active ? 'bg-on-light/25' : 'bg-fg-4'),
                    dot === 'dirty' && active && 'bg-on-light'
                  )}
                />
              </span>
              <span className="min-w-0 flex-1 truncate">{chain.id}</span>
              {dirty && <span className="sr-only">(unsaved)</span>}
              <span className={cn('text-2xs', active ? 'text-on-light/55' : 'text-fg-4 group-hover:text-fg-3')}>
                {startWord(chain)}
              </span>
            </a>
          </li>
        );
      })}
    </ul>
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
    </div>
  );
}

export function Sidebar() {
  const route = useRoute();
  const section = sectionOf(route);
  const diagnostics = useDiagnostics();
  const errors = diagnostics.filter(d => d.level === 'error').length;
  const total = diagnostics.length;
  return (
    <aside aria-label="Studio" className="flex h-full w-(--rs-sidebar-width) shrink-0 flex-col gap-3 py-2 pl-2 pr-1.5">
      <Workspace />
      <SearchButton />
      <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pt-1">
        <ul className="flex flex-col gap-0.5">
          <NavItem href={paths.overview()} icon={<LayoutGrid />} label="Overview" active={section === 'overview'} />
          <NavItem href={paths.chains()} icon={<Workflow />} label="Chains" active={section === 'chains'} />
          <NavItem
            href={paths.schedules()}
            icon={<CalendarClock />}
            label="Schedules"
            active={section === 'schedules'}
          />
          <NavItem href={paths.runs()} icon={<Play />} label="Runs" active={section === 'runs'} />
          <NavItem
            href="#"
            icon={<FlaskConical />}
            label="Tests"
            active={false}
            disabled
            trailing={
              <Badge tone="outline" className="h-4 px-1 text-[10px]">
                soon
              </Badge>
            }
          />
        </ul>
        <div>
          <SectionHeading>Chains</SectionHeading>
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
