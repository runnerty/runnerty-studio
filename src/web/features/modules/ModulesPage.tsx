import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  CircleAlert,
  Cog,
  ExternalLink,
  Package,
  PackagePlus,
  PackageSearch,
  RefreshCw,
  Search,
  TriangleAlert,
  Zap
} from 'lucide-react';
import { ModuleIcon } from './ModuleIcon.tsx';
import type { CatalogModule, ModuleCatalog, ModuleInfo, ModuleKind } from '../../../shared/api.ts';
import { isObject, parseDocument, valueAt } from '../../../shared/jsonedit.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  Chip,
  EmptyState,
  Input,
  SegmentedControl,
  Skeleton,
  Spinner,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tooltip,
  Tr,
  cn,
  toast
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { refreshModuleCatalog, useActiveModuleAdd, useModuleCatalog, useProject } from '../../client/queries.ts';
import { useConfigEditor } from '../chain-editor/useChainEditor.ts';
import { officialPackageOf } from '../config/model.tsx';
import { formatDate, useT } from '../../i18n/index.ts';
import { list as formatList } from '../../lib/format.ts';
import { AddModuleDialog } from './AddModuleDialog.tsx';
import { DeclareDialog } from './DeclareDialog.tsx';
import { ModuleInstallHost, moduleInstall } from './ModuleInstallDialog.tsx';

const GRID = 'grid grid-cols-1 gap-3 px-4 pb-4 md:grid-cols-2 xl:grid-cols-3';
const KIND_ICON: Record<ModuleKind, typeof Cog> = { executor: Cog, notifier: Bell, trigger: Zap, unknown: Package };
const SECTION: Record<string, string> = { executor: 'executors', notifier: 'notifiers', trigger: 'triggers' };
const KIND_LABEL = {
  executor: 'kind.executor',
  notifier: 'kind.notifier',
  trigger: 'kind.trigger',
  unknown: 'kind.unknown'
} as const satisfies Record<ModuleKind, string>;

interface Declared {
  id: string;
  type: string;
  kind: 'executor' | 'notifier' | 'trigger';
}

/** Declarations of the config (as the editor has it), with their kind. */
function useDeclared(): Declared[] {
  const editor = useConfigEditor();
  const text = editor?.doc.text;
  const base = editor?.doc.path;
  return useMemo(() => {
    if (text === undefined || !base) return [];
    const config = valueAt(parseDocument(text).value, base);
    if (!isObject(config)) return [];
    return (['executor', 'notifier', 'trigger'] as const).flatMap(kind => {
      const list = config[SECTION[kind]];
      return (Array.isArray(list) ? list : []).flatMap(item =>
        isObject(item) && typeof item.id === 'string' && typeof item.type === 'string'
          ? [{ id: item.id, type: item.type, kind }]
          : []
      );
    });
  }, [text, base]);
}

/**
 * Modules: what the project has installed (and declares), and the official list to add more. Adding runs
 * `runnerty add` on the server (one at a time) and ends in the declare form. "Other npm package…" installs a package
 * outside the official list, after showing what the registry says of it and asking to type its name.
 */
export function ModulesPage() {
  const t = useT('modules');
  const app = useT('app');
  const common = useT('common');
  const project = useProject();
  const catalog = useModuleCatalog();
  const declared = useDeclared();
  const active = useActiveModuleAdd();
  const [adding, setAdding] = useState<{ module: CatalogModule | null; jobId?: string } | null>(null);
  const [declaring, setDeclaring] = useState<string | null>(null);

  // `/modules?add=@runnerty/executor-http` (from a declaration whose module is missing): open its add dialog.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get('add');
    if (!wanted || !catalog.data) return;
    const found = catalog.data.modules.find(item => item.name === wanted);
    window.history.replaceState(null, '', '/modules');
    if (found) setAdding({ module: found });
    else
      toast({
        tone: 'warning',
        title: t('page.notInList', { name: wanted }),
        description: t('page.installWithNpm')
      });
  }, [catalog.data, t]);

  const modules = project.data?.modules ?? [];
  const missing = declared.filter(d => modules.length > 0 && !modules.some(m => m.type === d.type));

  return (
    <Page>
      <PageHeader title={app('page.modules')} description={t('page.description')} />
      {active && (
        <div className="flex items-center gap-3 rounded-card border border-accent-line bg-accent-soft px-4 py-2.5 text-xs text-fg">
          <Spinner />
          <span className="min-w-0 flex-1 truncate">
            {t.rich('page.adding', {
              name: active.name,
              command: active.command,
              mono: text => <span className="font-mono">{text}</span>
            })}
          </span>
          <Button size="sm" onClick={() => setAdding({ module: null, jobId: active.id })}>
            {common('action.show')}
          </Button>
        </div>
      )}
      {missing.length > 0 && (
        <Card className="border-[color-mix(in_srgb,var(--rs-error)_30%,transparent)]">
          <CardHeader
            icon={<CircleAlert className="text-error" />}
            title={t('missing.title', { count: missing.length })}
            description={t('missing.description')}
          />
          <ul className="flex flex-wrap gap-2 px-4 pb-4">
            {missing.map(d => {
              const official = officialPackageOf(d.type);
              const entry = official ? catalog.data?.modules.find(item => item.name === official) : undefined;
              return (
                <li key={`${d.kind}:${d.id}`} className="flex items-center gap-2 rounded-control bg-tile px-2.5 py-1.5">
                  <span className="font-mono text-[11.5px] text-fg">{d.id}</span>
                  <span className="font-mono text-2xs text-fg-3">{d.type}</span>
                  {entry ? (
                    <Button size="sm" icon={<PackagePlus />} onClick={() => setAdding({ module: entry })}>
                      {t('missing.add')}
                    </Button>
                  ) : (
                    <span className="text-2xs text-fg-3">{t('missing.installWithNpm')}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}
      <InstalledCard
        modules={modules}
        declared={declared}
        loading={project.isLoading}
        error={project.error}
        onDeclare={setDeclaring}
      />
      <CatalogCard
        catalog={catalog.data}
        loading={catalog.isLoading}
        error={catalog.error}
        modules={modules}
        declared={declared}
        onAdd={module => setAdding({ module })}
        onDeclare={setDeclaring}
        onOther={() => moduleInstall.requestPackage({ kind: 'none' })}
      />
      <AddModuleDialog
        open={adding !== null}
        module={adding?.module ?? null}
        jobId={adding?.jobId}
        onOpenChange={open => !open && setAdding(null)}
        onDeclare={type => setDeclaring(type)}
      />
      <DeclareDialog
        open={declaring !== null}
        type={declaring ?? undefined}
        onOpenChange={open => !open && setDeclaring(null)}
        link
      />
      <ModuleInstallHost onDeclare={setDeclaring} />
    </Page>
  );
}

function InstalledCard({
  modules,
  declared,
  loading,
  error,
  onDeclare
}: {
  modules: ModuleInfo[];
  declared: Declared[];
  loading: boolean;
  error: Error | null;
  onDeclare: (type: string) => void;
}) {
  const t = useT('modules');
  return (
    <Card>
      <CardHeader title={t('installed.title')} description={t('installed.description')} />
      {loading ? (
        <div className="px-4 pb-4">
          <Skeleton className="h-40" />
        </div>
      ) : error ? (
        <EmptyState
          compact
          tone="error"
          icon={<TriangleAlert />}
          title={t('installed.loadError')}
          description={error.message}
        />
      ) : modules.length === 0 ? (
        <EmptyState
          compact
          icon={<Package />}
          title={t('installed.empty.title')}
          description={t('installed.empty.description')}
        />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>{t('installed.column.module')}</Th>
              <Th>{t('installed.column.kind')}</Th>
              <Th>{t('installed.column.declaredAs')}</Th>
              <Th align="right">{t('installed.column.version')}</Th>
            </tr>
          </THead>
          <TBody>
            {modules.map(m => {
              const ids = declared.filter(d => d.type === m.type);
              const Icon = KIND_ICON[m.kind];
              return (
                <Tr key={m.name}>
                  <Td>
                    {/* The type written in config.json: on hover, and read after the name (it is the name of the
                        package, spelled for the engine). */}
                    <span className="flex items-center gap-2" title={m.type}>
                      <ModuleIcon plain kind={m.kind} type={m.type} size={15} aria-hidden="true" />
                      <span className="font-medium text-fg">{m.name}</span>
                      <span className="sr-only">{t('installed.typeOf', { type: m.type })}</span>
                    </span>
                  </Td>
                  <Td>
                    <span className="flex items-center gap-1.5 capitalize [&_svg]:size-3.5 [&_svg]:text-fg-3">
                      <Icon />
                      {t(KIND_LABEL[m.kind])}
                    </span>
                  </Td>
                  <Td>
                    {ids.length ? (
                      <span className="flex flex-wrap gap-x-3 gap-y-1">
                        {ids.map(d => (
                          <a
                            key={d.id}
                            href={`/config#${SECTION[d.kind]}/${encodeURIComponent(d.id)}`}
                            className="font-mono text-[11.5px] text-fg-2 hover:text-fg hover:underline hover:underline-offset-2"
                          >
                            {d.id}
                          </a>
                        ))}
                      </span>
                    ) : m.kind === 'unknown' ? (
                      <span className="text-fg-3">{t('installed.unknownKind')}</span>
                    ) : (
                      <Button size="sm" icon={<PackagePlus />} onClick={() => onDeclare(m.type)}>
                        {t('installed.declare')}
                      </Button>
                    )}
                  </Td>
                  <Td align="right" mono>
                    {m.version}
                  </Td>
                </Tr>
              );
            })}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

type KindFilter = 'all' | 'executor' | 'notifier' | 'trigger';

function CatalogCard({
  catalog,
  loading,
  error,
  modules,
  declared,
  onAdd,
  onDeclare,
  onOther
}: {
  catalog: ModuleCatalog | undefined;
  loading: boolean;
  error: Error | null;
  modules: ModuleInfo[];
  declared: Declared[];
  onAdd: (module: CatalogModule) => void;
  onDeclare: (type: string) => void;
  /** Install a package outside the official list. */
  onOther: () => void;
}) {
  const t = useT('modules');
  const common = useT('common');
  const [query, setQuery] = useState('');
  const [kind, setKind] = useState<KindFilter>('all');
  const [tags, setTags] = useState<string[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const list = useMemo(() => catalog?.modules ?? [], [catalog]);
  const topTags = useMemo(() => {
    const count = new Map<string, number>();
    for (const module of list) for (const tag of module.tags) count.set(tag, (count.get(tag) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 12);
  }, [list]);
  const text = query.trim().toLowerCase();
  const shown = list
    .filter(module => kind === 'all' || module.kind === kind)
    .filter(module => tags.every(tag => module.tags.includes(tag)))
    .filter(
      module =>
        !text ||
        [module.title, module.name, module.description, ...module.tags].some(field =>
          field.toLowerCase().includes(text)
        )
    )
    .sort((a, b) => Number(Boolean(b.support)) - Number(Boolean(a.support)) || a.title.localeCompare(b.title));
  const available = shown.filter(module => module.support);
  const unavailable = shown.filter(module => !module.support);
  // The modules without a version are folded. Opened by hand they stay open; a search or a tag that finds only
  // such modules opens them too, and folding them then holds for that search.
  const [othersOpen, setOthersOpen] = useState(false);
  const [closedFor, setClosedFor] = useState<string | null>(null);
  const search = `${text}\u0000${tags.join(',')}`;
  const found = (text !== '' || tags.length > 0) && available.length === 0;
  const showOthers = closedFor === search ? false : othersOpen || found;
  const toggleOthers = () => {
    setOthersOpen(!showOthers);
    setClosedFor(showOthers ? search : null);
  };
  const item = (module: CatalogModule) => (
    <CatalogItem
      key={module.name}
      module={module}
      major={catalog?.major ?? 4}
      installed={modules.find(m => m.name === module.name)}
      onAdd={onAdd}
      onDeclare={onDeclare}
      declared={declared}
    />
  );
  const refresh = async () => {
    setRefreshing(true);
    try {
      const next = await refreshModuleCatalog();
      if (next.error) toast({ tone: 'warning', title: t('catalog.readError'), description: next.error });
    } catch (failure) {
      toast({ tone: 'error', title: t('catalog.refreshError'), description: (failure as Error).message });
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Card>
      <CardHeader
        title={t('catalog.title')}
        description={t('catalog.description')}
        actions={
          <>
            {catalog?.error && <SourceWarning error={catalog.error} />}
            <Tooltip content={catalog ? <SourceNote catalog={catalog} /> : t('catalog.refreshHint')}>
              <Button size="sm" icon={<RefreshCw />} loading={refreshing} onClick={() => void refresh()}>
                {common('action.refresh')}
              </Button>
            </Tooltip>
            <Button size="sm" icon={<PackageSearch />} onClick={onOther}>
              {t('other.button')}
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-3 px-4 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            icon={<Search />}
            size="sm"
            className="w-72"
            placeholder={t('catalog.search')}
            aria-label={t('catalog.search')}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <SegmentedControl
            label={t('catalog.kind')}
            size="sm"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: 'all', label: t('kinds.all') },
              { value: 'executor', label: t('kinds.executor') },
              { value: 'notifier', label: t('kinds.notifier') },
              { value: 'trigger', label: t('kinds.trigger') }
            ]}
          />
          {shown.length < list.length && (
            <span className="ml-auto text-2xs text-fg-3">
              {t('catalog.shown', { shown: shown.length, total: list.length })}
            </span>
          )}
        </div>
        {topTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label={t('catalog.tags')}>
            {topTags.map(([tag, count]) => (
              <Chip
                key={tag}
                selected={tags.includes(tag)}
                count={count}
                onSelectedChange={on =>
                  setTags(current => (on ? [...current, tag] : current.filter(item => item !== tag)))
                }
              >
                {tag}
              </Chip>
            ))}
          </div>
        )}
      </div>
      {loading ? (
        <div className="grid grid-cols-1 gap-3 px-4 pb-4 md:grid-cols-2 xl:grid-cols-3">
          {[0, 1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-36" />
          ))}
        </div>
      ) : error ? (
        <EmptyState
          compact
          tone="error"
          icon={<TriangleAlert />}
          title={t('catalog.loadError')}
          description={error.message}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          compact
          icon={<Search />}
          title={t('catalog.noMatch.title')}
          description={t('catalog.noMatch.description')}
        />
      ) : (
        <>
          {available.length > 0 && <ul className={GRID}>{available.map(item)}</ul>}
          {unavailable.length > 0 && (
            <div className="px-4 pb-4">
              <button
                type="button"
                aria-expanded={showOthers}
                onClick={toggleOthers}
                className="flex items-center gap-1.5 text-xs text-fg-3 hover:text-fg"
              >
                <ChevronRight
                  className={cn('size-3.5 transition-transform', showOthers && 'rotate-90')}
                  aria-hidden="true"
                />
                {t('catalog.noVersionGroup', { count: unavailable.length, major: String(catalog?.major ?? 4) })}
              </button>
              {showOthers && <ul className={cn(GRID, 'mt-3 px-0 pb-0')}>{unavailable.map(item)}</ul>}
            </div>
          )}
        </>
      )}
    </Card>
  );
}

function SourceNote({ catalog }: { catalog: ModuleCatalog }) {
  const t = useT('modules');
  const when = catalog.fetchedAt ? new Date(catalog.fetchedAt) : null;
  const date = when && !Number.isNaN(when.getTime()) ? formatDate(when, { dateStyle: 'medium' }) : null;
  const cached = catalog.source === 'cache';
  const text =
    catalog.source === 'bundled'
      ? t('catalog.bundled')
      : date
        ? cached
          ? t('catalog.officialUpdatedCached', { date })
          : t('catalog.officialUpdated', { date })
        : cached
          ? t('catalog.officialCached')
          : t('catalog.official');
  return (
    <>
      {t('catalog.refreshHint')}
      <span className="block text-fg-3">{text}</span>
    </>
  );
}

/** The official list could not be read: what is shown is an older copy. */
function SourceWarning({ error }: { error: string }) {
  const t = useT('modules');
  return (
    <Tooltip content={error}>
      <span className="flex items-center gap-1 text-2xs text-warning" tabIndex={0}>
        <TriangleAlert className="size-3" aria-hidden="true" />
        {t('catalog.readError')}
      </span>
    </Tooltip>
  );
}

function CatalogItem({
  module,
  major,
  installed,
  declared,
  onAdd,
  onDeclare
}: {
  module: CatalogModule;
  major: number;
  installed: ModuleInfo | undefined;
  declared: Declared[];
  onAdd: (module: CatalogModule) => void;
  onDeclare: (type: string) => void;
}) {
  const t = useT('modules');
  const common = useT('common');
  const ids = installed ? declared.filter(d => d.type === installed.type) : [];
  const supported = Boolean(module.support);
  const KindIcon = KIND_ICON[module.kind];
  return (
    // Without a version for this Runnerty only the icon is dimmed: dimmed text would fall below the contrast minimum.
    <li className="flex min-w-0 flex-col gap-2.5 rounded-control border border-line p-3.5">
      <div className="flex items-start gap-2.5">
        <span className={cn('flex size-8 shrink-0 items-center justify-center', !supported && 'opacity-50')}>
          <ModuleIcon plain kind={module.kind} type={module.name} size={18} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h3 className="truncate text-[13px] font-semibold text-fg">{module.title}</h3>
            {module.support?.status && module.support.status !== 'stable' && (
              <span className="text-2xs text-fg-3">{module.support.status}</span>
            )}
            {module.deprecated && <Badge tone="warning">{t('item.deprecated')}</Badge>}
          </div>
          <p className="truncate font-mono text-[11px] text-fg-3">{module.name}</p>
        </div>
        {/* What it is, said: two modules can share a title (Mail the executor, Mail the notifier). */}
        <span className="flex shrink-0 items-center gap-1 pt-0.5 text-2xs font-medium capitalize text-fg-2 [&_svg]:size-3 [&_svg]:text-fg-3">
          <KindIcon aria-hidden="true" />
          {t(KIND_LABEL[module.kind])}
        </span>
      </div>
      <p className="line-clamp-2 min-h-[34px] text-xs leading-[17px] text-fg-2">{module.description}</p>
      {module.deprecated && <p className="text-2xs text-warning">{module.deprecated}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-1">
        <Tooltip content={t('item.repository')}>
          <a
            href={module.repository}
            target="_blank"
            rel="noreferrer noopener"
            data-external
            aria-label={t('item.repositoryOf', { name: module.title })}
            className="inline-flex size-6 items-center justify-center rounded-small text-fg-3 hover:bg-tile hover:text-fg"
          >
            <ExternalLink className="size-3.5" aria-hidden="true" />
          </a>
        </Tooltip>
        {module.docs && (
          <Tooltip content={t('item.docs')}>
            <a
              href={module.docs}
              target="_blank"
              rel="noreferrer noopener"
              data-external
              aria-label={t('item.docsOf', { name: module.title })}
              className="inline-flex size-6 items-center justify-center rounded-small text-fg-3 hover:bg-tile hover:text-fg"
            >
              <BookOpen className="size-3.5" aria-hidden="true" />
            </a>
          </Tooltip>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {installed ? (
            <>
              <span className="flex items-center gap-1 text-2xs text-end">
                <Check className="size-3" aria-hidden="true" />
                {t('item.installed', { version: installed.version })}
              </span>
              {ids.length === 0 && installed.kind !== 'unknown' && (
                <Button size="sm" onClick={() => onDeclare(installed.type)}>
                  {t('installed.declare')}
                </Button>
              )}
            </>
          ) : supported ? (
            <Button size="sm" icon={<PackagePlus />} onClick={() => onAdd(module)}>
              {common('action.add')}
            </Button>
          ) : (
            <Tooltip content={t('item.otherMajors', { majors: formatList(module.majors.map(String)) })}>
              <span className="text-2xs text-fg-3" tabIndex={0}>
                {t('item.noVersion', { major: String(major) })}
              </span>
            </Tooltip>
          )}
        </div>
      </div>
      {!installed && module.installed && module.installedVersion && (
        <p className="text-2xs text-fg-3">{t('item.inNodeModules', { version: module.installedVersion })}</p>
      )}
    </li>
  );
}
