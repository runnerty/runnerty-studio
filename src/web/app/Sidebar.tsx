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
  Languages,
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
  RunnertyLogo,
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
import { themeLabel, useTheme } from '../lib/theme.ts';
import type { ThemeSetting } from '../lib/theme.ts';
import { languageSettingLabel, useLanguageSetting } from '../lib/language.ts';
import type { LanguageSetting } from '../lib/language.ts';
import { SIDEBAR_ID, useSidebar } from '../lib/sidebar.ts';
import { useFailedCount } from '../features/tests/index.ts';
import { LANGUAGE_CODES, startLineText, useT } from '../i18n/index.ts';
import { StartIcon } from '../features/chains/ChainsTable.tsx';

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
    <div className="mb-0.5 flex h-[24px] items-center justify-between pl-2.5 pr-1">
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
  const t = useT('app');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex h-12 w-full items-center gap-2.5 rounded-card border border-line bg-tile px-2 text-left transition-colors hover:bg-tile-hover data-[state=open]:bg-tile-hover"
        >
          <RunnertyLogo aria-hidden="true" className="size-8 shrink-0" />
          <span className="min-w-0 flex-1">
            {data ? (
              <>
                <span className="block truncate text-[13px] font-semibold text-fg">{data.name}</span>
                <span className="block truncate text-2xs text-fg-3">
                  runnerty {data.engine.version}
                  {data.engine.source === 'global' && ` · ${t('engine.globalShort')}`}
                </span>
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
        <DropdownMenuLabel>{t('workspace.projectFolder')}</DropdownMenuLabel>
        <p className="break-all px-2 pb-2 font-mono text-[11px] text-fg-2">{data?.root}</p>
        <DropdownMenuItem
          icon={<Copy />}
          onSelect={() => {
            if (data)
              void navigator.clipboard
                ?.writeText(data.root)
                .then(() => toast({ title: t('workspace.pathCopied'), duration: 1500 }));
          }}
        >
          {t('workspace.copyPath')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function SearchButton() {
  const open = useCommandPalette(s => s.setOpen);
  const common = useT('common');
  return (
    <button
      type="button"
      onClick={() => open(true)}
      className="flex h-8 w-full items-center gap-2 rounded-control border border-line bg-tile px-2.5 text-[13px] text-fg-3 transition-colors hover:border-line-strong hover:text-fg-2"
    >
      <Search className="size-3.5" />
      <span className="flex-1 text-left">{common('action.search')}</span>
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
  const t = useT('app');
  const common = useT('common');
  const label = [
    state === 'new' && t('chainList.state.new'),
    state === 'modified' && t('chainList.state.modified'),
    p?.error && common('count.errors', { count: p.error }),
    p?.warning && common('count.warnings', { count: p.warning }),
    chain.parseError && t('chainList.state.invalidJson')
  ]
    .filter(Boolean)
    .join(', ');
  const startTitle = t(`chainList.start.${item.primaryStart}`);
  const startLines = item.starts.map(start => startLineText(start.text));
  return (
    <li className="group/item relative">
      <ChainContextMenu chainId={chain.id}>
        <a
          href={paths.chain(chain.id)}
          aria-current={active ? 'page' : undefined}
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
          <span
            // The actions button shows over the end of the name (hover, focus, its menu open): the name makes room.
            className={cn(
              'min-w-0 flex-1 truncate',
              state !== 'new' &&
                'group-hover/item:pr-6 group-focus-within/item:pr-6 group-has-[[data-state=open]]/item:pr-6'
            )}
            title={chain.name ? `${chain.id} — ${chain.name}` : chain.id}
          >
            {chain.id}
          </span>
          {label && <span className="sr-only">({label})</span>}
          {state === 'new' && (
            <span
              aria-hidden="true"
              className={cn(
                'rounded-[4px] px-1 text-[10px] font-medium leading-4 group-hover/item:invisible group-focus-within/item:invisible',
                active ? 'bg-on-light/10 text-on-light/70' : 'bg-accent-soft text-accent-text'
              )}
            >
              {t('chainList.new')}
            </span>
          )}
          <Tooltip
            side="right"
            content={
              <span className="flex flex-col gap-0.5">
                <span>{startTitle}</span>
                {startLines.map((line, index) => (
                  <span key={index} className="font-mono font-normal text-fg-2">
                    {line}
                  </span>
                ))}
              </span>
            }
          >
            <span role="img" aria-label={[startTitle, ...startLines].join(': ')} className="flex shrink-0">
              <StartIcon kind={item.primaryStart} className={active ? 'text-on-light/70' : undefined} />
            </span>
          </Tooltip>
        </a>
      </ChainContextMenu>
      <span
        className={cn(
          'absolute right-7 top-1/2 flex -translate-y-1/2 opacity-0 transition-opacity',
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
  const t = useT('app');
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
        {t('chainList.empty')}{' '}
        <button type="button" className="text-fg-2 underline underline-offset-2" onClick={() => void openCreateChain()}>
          {t('chainList.createOne')}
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
          placeholder={t('chainList.filter')}
          aria-label={t('chainList.filterLabel')}
          value={query}
          onChange={e => setQuery(e.target.value)}
          onKeyDown={e => e.key === 'Escape' && setQuery('')}
          className="mx-0.5 mb-0.5"
        />
      )}
      {shown.length === 0 && <p className="px-2.5 text-2xs text-fg-3">{t('chainList.noMatch', { query })}</p>}
      {groups.map(group => (
        <div key={group.name || '-'} className="flex flex-col gap-px">
          {grouped && (
            <h3 className="flex items-center gap-1.5 px-2.5 pt-1 pb-0.5 text-[10.5px] font-medium text-fg-3">
              <FolderTree className="size-3" aria-hidden="true" />
              {group.name || t('chainList.noNamespace')}
            </h3>
          )}
          <ul
            className="flex flex-col gap-px"
            aria-label={
              grouped
                ? group.name
                  ? t('chainList.namespace', { name: group.name })
                  : t('chainList.namespaceNone')
                : undefined
            }
          >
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

/** System / Light / Dark, at the foot of the sidebar: icons only, named by their tooltip and to screen readers. */
function ThemeControl() {
  const setting = useTheme(s => s.setting);
  const setTheme = useTheme(s => s.setTheme);
  const t = useT('app');
  return (
    <SegmentedControl
      label={t('theme.label')}
      size="sm"
      value={setting}
      onValueChange={setTheme}
      options={(['system', 'light', 'dark'] as const).map(value => ({
        value,
        label: THEME_ICON[value],
        ariaLabel: themeLabel(value),
        tooltip: `${t('theme.label')}: ${themeLabel(value)}`
      }))}
      className="[&>button]:h-5 [&>button]:px-2"
    />
  );
}

/**
 * System / English / Español, beside the theme: the same kind of radio group. The languages show their code and are
 * named in their own language (with its `lang`, so a screen reader says them right).
 */
function LanguageControl() {
  const setting = useLanguageSetting(s => s.setting);
  const setLanguage = useLanguageSetting(s => s.setLanguage);
  const t = useT('app');
  const options: LanguageSetting[] = ['system', ...LANGUAGE_CODES];
  return (
    <SegmentedControl
      label={t('language.label')}
      size="sm"
      value={setting}
      onValueChange={setLanguage}
      options={options.map(value => ({
        value,
        label:
          value === 'system' ? (
            <Languages />
          ) : (
            <span lang={value} className="font-mono text-[10px] uppercase tracking-[0.02em]">
              {value}
            </span>
          ),
        ariaLabel: languageSettingLabel(value),
        lang: value === 'system' ? undefined : value,
        tooltip: `${t('language.label')}: ${languageSettingLabel(value)}`
      }))}
      className="[&>button]:h-5 [&>button]:px-2"
    />
  );
}

function Settings() {
  return (
    <div className="mt-2 flex items-center justify-between gap-2 border-t border-line pt-2">
      <ThemeControl />
      <LanguageControl />
    </div>
  );
}

function EngineBlock() {
  const project = useProject();
  const data = project.data;
  const t = useT('app');
  return (
    <div className="rounded-card border border-line bg-tile px-3 py-2.5">
      {data ? (
        <>
          <div className="flex items-center gap-2">
            <StatusDot
              status={data.engine.tested && data.engine.source !== 'global' ? 'end' : 'warning'}
              label={null}
            />
            <span className="flex-1 truncate text-xs font-medium text-fg">
              {t('engine.version', { version: data.engine.version })}
            </span>
          </div>
          <p className="mt-0.5 pl-[15px] text-2xs text-fg-3">
            Node {data.node} · Studio {data.studio}
          </p>
          {data.engine.source === 'global' && (
            <Tooltip content={t('engine.globalHint', { location: data.engine.location })} side="right">
              <p
                tabIndex={0}
                className="mt-1.5 rounded-[5px] bg-warning-soft px-1.5 py-1 text-2xs leading-4 text-warning"
              >
                {t('engine.global')}
              </p>
            </Tooltip>
          )}
          {!data.engine.tested && (
            <Tooltip content={t('engine.newerHint', { tested: data.engine.testedVersion })} side="right">
              <p
                tabIndex={0}
                className="mt-1.5 rounded-[5px] bg-warning-soft px-1.5 py-1 text-2xs leading-4 text-warning"
              >
                {t('engine.newer', { tested: data.engine.testedVersion })}
              </p>
            </Tooltip>
          )}
        </>
      ) : project.isError ? (
        <p className="text-2xs text-fg-3">{t('engine.unavailable')}</p>
      ) : (
        <>
          <Skeleton className="h-3 w-32" />
          <Skeleton className="mt-1.5 h-2.5 w-24" />
        </>
      )}
      <Settings />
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
  const t = useT('app');
  const common = useT('common');
  const open = useSidebar(s => s.open);
  return (
    // Hidden, the outer box closes to no width (the aside keeps its own, so nothing reflows while it slides) and is
    // inert and, once closed, invisible: out of the tab order and of the accessibility tree.
    <div
      id={SIDEBAR_ID}
      inert={!open}
      className={cn(
        'h-full shrink-0 overflow-hidden transition-[width,visibility] duration-(--rs-medium) ease-(--rs-ease)',
        open ? 'w-(--rs-sidebar-width)' : 'invisible w-0'
      )}
    >
      <aside aria-label="Studio" className="flex h-full w-(--rs-sidebar-width) flex-col gap-3 py-2 pl-2 pr-1.5">
        <Workspace />
        <SearchButton />
        <nav aria-label={t('sidebar.main')} className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pt-1">
          <ul className="flex flex-col gap-0.5">
            <NavItem
              href={paths.overview()}
              icon={<LayoutGrid />}
              label={t('page.overview')}
              active={section === 'overview'}
            />
            <NavItem href={paths.chains()} icon={<Workflow />} label={t('page.chains')} active={section === 'chains'} />
            <NavItem href={paths.map()} icon={<Network />} label={t('page.map')} active={section === 'map'} />
            <NavItem
              href={paths.schedules()}
              icon={<CalendarClock />}
              label={t('page.schedules')}
              active={section === 'schedules'}
            />
            <NavItem
              href={paths.scheduler()}
              icon={<DatabaseZap />}
              label={t('page.scheduler')}
              active={section === 'scheduler'}
            />
            <NavItem href={paths.runs()} icon={<Play />} label={t('page.runs')} active={section === 'runs'} />
            <NavItem href={paths.watch()} icon={<Binoculars />} label={t('page.watch')} active={section === 'watch'} />
            <NavItem
              href={paths.tests()}
              icon={<FlaskConical />}
              label={t('page.tests')}
              active={section === 'tests'}
              trailing={
                failedTests > 0 ? (
                  <span
                    className={cn(
                      'tabular min-w-5 rounded-full px-1.5 text-center text-[10.5px] font-semibold leading-[18px]',
                      section === 'tests' ? 'bg-on-light/10 text-on-light' : 'bg-error-soft text-error'
                    )}
                    aria-label={t('sidebar.failedTests', { count: failedTests })}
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
                  aria-label={t('sidebar.newChain')}
                  title={t('sidebar.newChain')}
                  onClick={() => void openCreateChain()}
                  className="flex size-[24px] items-center justify-center rounded-[5px] text-fg-3 transition-colors hover:bg-tile-hover hover:text-fg"
                >
                  <Plus className="size-3.5" />
                </button>
              }
            >
              {t('sidebar.chains')}
            </SectionHeading>
            <ChainList route={route} />
          </div>
          <div>
            <SectionHeading>{t('sidebar.project')}</SectionHeading>
            <ul className="flex flex-col gap-0.5">
              <NavItem
                href={paths.config()}
                icon={<Settings2 />}
                label={t('page.config')}
                active={section === 'config'}
              />
              <NavItem
                href={paths.modules()}
                icon={<Package />}
                label={t('page.modules')}
                active={section === 'modules'}
              />
              <NavItem
                href={paths.environment()}
                icon={<KeyRound />}
                label={t('page.environment')}
                active={section === 'environment'}
              />
              <NavItem
                href={paths.problems()}
                icon={<TriangleAlert />}
                label={t('page.problems')}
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
                      aria-label={common('count.problems', { count: total })}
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
    </div>
  );
}
