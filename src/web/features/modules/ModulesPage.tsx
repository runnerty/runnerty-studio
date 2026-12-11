import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  CircleAlert,
  Cog,
  ExternalLink,
  Package,
  PackagePlus,
  RefreshCw,
  Search,
  TriangleAlert,
  Zap
} from 'lucide-react';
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
  StatusDot,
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
import { AddModuleDialog } from './AddModuleDialog.tsx';
import { DeclareDialog } from './DeclareDialog.tsx';

const KIND_ICON: Record<ModuleKind, typeof Cog> = { executor: Cog, notifier: Bell, trigger: Zap, unknown: Package };
const SECTION: Record<string, string> = { executor: 'executors', notifier: 'notifiers', trigger: 'triggers' };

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
 * `runnerty add` on the server (one at a time) and ends in the declare form.
 */
export function ModulesPage() {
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
      toast({ tone: 'warning', title: `${wanted} is not in the official list`, description: 'Install it with npm.' });
  }, [catalog.data]);

  const modules = project.data?.modules ?? [];
  const missing = declared.filter(d => modules.length > 0 && !modules.some(m => m.type === d.type));

  return (
    <Page>
      <PageHeader
        title="Modules"
        description="Executors, notifiers and triggers: installed in the project, declared in config.json, and the official list to add more."
      />
      {active && (
        <div className="flex items-center gap-3 rounded-card border border-accent-line bg-accent-soft px-4 py-2.5 text-xs text-fg">
          <Spinner />
          <span className="min-w-0 flex-1 truncate">
            Adding <span className="font-mono">{active.name}</span>: {active.command}
          </span>
          <Button size="sm" onClick={() => setAdding({ module: null, jobId: active.id })}>
            Show
          </Button>
        </div>
      )}
      {missing.length > 0 && (
        <Card className="border-[color-mix(in_srgb,var(--rs-error)_30%,transparent)]">
          <CardHeader
            icon={<CircleAlert className="text-error" />}
            title={
              missing.length === 1
                ? 'A declared module is not installed'
                : `${missing.length} declared modules are not installed`
            }
            description="config.json declares them, but node_modules has no module for them: the engine refuses the config."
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
                      Add module
                    </Button>
                  ) : (
                    <span className="text-2xs text-fg-3">install it with npm</span>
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
  return (
    <Card>
      <CardHeader
        title="Installed"
        description="Runnerty modules in node_modules, each with its schema.json, and the ids config.json declares them as."
        actions={<Badge>{modules.length}</Badge>}
      />
      {loading ? (
        <div className="px-4 pb-4">
          <Skeleton className="h-40" />
        </div>
      ) : error ? (
        <EmptyState
          compact
          tone="error"
          icon={<TriangleAlert />}
          title="Could not load the modules"
          description={error.message}
        />
      ) : modules.length === 0 ? (
        <EmptyState
          compact
          icon={<Package />}
          title="No modules installed"
          description="Add one from the official list below."
        />
      ) : (
        <Table>
          <THead>
            <tr>
              <Th>Module</Th>
              <Th>Kind</Th>
              <Th>Type in config.json</Th>
              <Th>Declared as</Th>
              <Th>Schema</Th>
              <Th align="right">Version</Th>
            </tr>
          </THead>
          <TBody>
            {modules.map(m => {
              const ids = declared.filter(d => d.type === m.type);
              const Icon = KIND_ICON[m.kind];
              return (
                <Tr key={m.name}>
                  <Td>
                    <span className="flex items-center gap-2">
                      <StatusDot
                        status={ids.length ? 'end' : 'neutral'}
                        size="xs"
                        label={ids.length ? 'Declared in config.json' : 'Not declared'}
                      />
                      <span className="font-medium text-fg">{m.name}</span>
                    </span>
                  </Td>
                  <Td>
                    <span className="flex items-center gap-1.5 capitalize [&_svg]:size-3.5 [&_svg]:text-fg-3">
                      <Icon />
                      {m.kind}
                    </span>
                  </Td>
                  <Td mono>{m.type}</Td>
                  <Td>
                    {ids.length ? (
                      <span className="flex flex-wrap gap-1">
                        {ids.map(d => (
                          <a
                            key={d.id}
                            href={`/config#${SECTION[d.kind]}/${encodeURIComponent(d.id)}`}
                            className="rounded-small bg-tile-hover px-1.5 font-mono text-[11px] leading-5 text-fg-2 hover:text-fg"
                          >
                            {d.id}
                          </a>
                        ))}
                      </span>
                    ) : m.kind === 'unknown' ? (
                      <span className="text-fg-3">unknown kind</span>
                    ) : (
                      <Button size="sm" icon={<PackagePlus />} onClick={() => onDeclare(m.type)}>
                        Declare
                      </Button>
                    )}
                  </Td>
                  <Td className="text-2xs">
                    {[m.schema.config && 'config', m.schema.params && 'params', m.sample?.length && 'sample']
                      .filter(Boolean)
                      .join(' · ') || <span className="text-fg-3">—</span>}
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
  onDeclare
}: {
  catalog: ModuleCatalog | undefined;
  loading: boolean;
  error: Error | null;
  modules: ModuleInfo[];
  declared: Declared[];
  onAdd: (module: CatalogModule) => void;
  onDeclare: (type: string) => void;
}) {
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
  const refresh = async () => {
    setRefreshing(true);
    try {
      const next = await refreshModuleCatalog();
      if (next.error) toast({ tone: 'warning', title: 'The official list could not be read', description: next.error });
    } catch (failure) {
      toast({ tone: 'error', title: 'Could not refresh the list', description: (failure as Error).message });
    } finally {
      setRefreshing(false);
    }
  };
  return (
    <Card>
      <CardHeader
        title="Add a module"
        description="The official @runnerty modules. Those with a version for this project's Runnerty can be added."
        actions={
          <>
            {catalog && <SourceNote catalog={catalog} />}
            <Tooltip content="Read the official list again">
              <Button size="sm" icon={<RefreshCw />} loading={refreshing} onClick={() => void refresh()}>
                Refresh
              </Button>
            </Tooltip>
          </>
        }
      />
      <div className="flex flex-col gap-3 px-4 pb-3">
        <div className="flex flex-wrap items-center gap-2">
          <Input
            icon={<Search />}
            size="sm"
            className="w-72"
            placeholder="Search modules"
            aria-label="Search modules"
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <SegmentedControl
            label="Kind"
            size="sm"
            value={kind}
            onValueChange={setKind}
            options={[
              { value: 'all', label: 'All' },
              { value: 'executor', label: 'Executors' },
              { value: 'notifier', label: 'Notifiers' },
              { value: 'trigger', label: 'Triggers' }
            ]}
          />
          <span className="ml-auto text-2xs text-fg-3">
            {shown.length} of {list.length}
          </span>
        </div>
        {topTags.length > 0 && (
          <div className="flex flex-wrap gap-1.5" aria-label="Tags">
            {topTags.map(([tag, count]) => (
              <Chip
                key={tag}
                selected={tags.includes(tag)}
                count={count}
                onSelectedChange={on => setTags(current => (on ? [...current, tag] : current.filter(t => t !== tag)))}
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
          title="Could not load the list"
          description={error.message}
        />
      ) : shown.length === 0 ? (
        <EmptyState
          compact
          icon={<Search />}
          title="No module matches"
          description="Change the search or the filters."
        />
      ) : (
        <ul className="grid grid-cols-1 gap-3 px-4 pb-4 md:grid-cols-2 xl:grid-cols-3">
          {shown.map(module => (
            <CatalogItem
              key={module.name}
              module={module}
              major={catalog?.major ?? 4}
              installed={modules.find(m => m.name === module.name)}
              declared={declared}
              onAdd={onAdd}
              onDeclare={onDeclare}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

function SourceNote({ catalog }: { catalog: ModuleCatalog }) {
  const when = catalog.fetchedAt ? new Date(catalog.fetchedAt) : null;
  const date =
    when && !Number.isNaN(when.getTime()) ? when.toLocaleDateString(undefined, { dateStyle: 'medium' }) : null;
  const text =
    catalog.source === 'bundled'
      ? 'Bundled list (offline)'
      : `Official list${date ? ` · updated ${date}` : ''}${catalog.source === 'cache' ? ' (cached)' : ''}`;
  const note = <span className="text-2xs text-fg-3">{text}</span>;
  if (!catalog.error) return note;
  return (
    <Tooltip content={catalog.error}>
      <span className="flex items-center gap-1 text-2xs text-fg-3" tabIndex={0}>
        <TriangleAlert className="size-3 text-warning" aria-hidden="true" />
        {text}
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
  const Icon = KIND_ICON[module.kind];
  const ids = installed ? declared.filter(d => d.type === installed.type) : [];
  const supported = Boolean(module.support);
  return (
    // Without a version for this Runnerty only the icon is dimmed: dimmed text would fall below the contrast minimum.
    <li className="flex min-w-0 flex-col gap-2.5 rounded-control border border-line bg-tile/50 p-3.5">
      <div className="flex items-start gap-2.5">
        <span
          className={cn(
            'flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-tile text-fg-2 [&_svg]:size-4',
            !supported && 'opacity-50'
          )}
        >
          <Icon />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h3 className="truncate text-[13px] font-semibold text-fg">{module.title}</h3>
            {module.support?.status && module.support.status !== 'stable' && (
              <Badge tone="accent">{module.support.status}</Badge>
            )}
            {module.deprecated && <Badge tone="warning">deprecated</Badge>}
          </div>
          <p className="truncate font-mono text-[11px] text-fg-3">{module.name}</p>
        </div>
      </div>
      <p className="line-clamp-2 min-h-[34px] text-xs leading-[17px] text-fg-2">{module.description}</p>
      {module.deprecated && <p className="text-2xs text-warning">{module.deprecated}</p>}
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <a
          href={module.repository}
          target="_blank"
          rel="noreferrer noopener"
          data-external
          className="inline-flex items-center gap-1 text-2xs text-fg-3 hover:text-fg"
        >
          <ExternalLink className="size-3" aria-hidden="true" />
          Repository
        </a>
        {module.docs && (
          <a
            href={module.docs}
            target="_blank"
            rel="noreferrer noopener"
            data-external
            className="inline-flex items-center gap-1 text-2xs text-fg-3 hover:text-fg"
          >
            <BookOpen className="size-3" aria-hidden="true" />
            Docs
          </a>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {installed ? (
            <>
              <Badge tone="success">installed {installed.version}</Badge>
              {ids.length === 0 && installed.kind !== 'unknown' && (
                <Button size="sm" onClick={() => onDeclare(installed.type)}>
                  Declare
                </Button>
              )}
            </>
          ) : supported ? (
            <Button size="sm" icon={<PackagePlus />} onClick={() => onAdd(module)}>
              Add
            </Button>
          ) : (
            <Tooltip content={`It has versions for Runnerty ${module.majors.join(', ')}.`}>
              <span className="text-2xs text-fg-3" tabIndex={0}>
                No version for Runnerty {major} yet
              </span>
            </Tooltip>
          )}
        </div>
      </div>
      {installed && ids.length > 0 && (
        <p className="truncate text-2xs text-fg-3">
          Declared as <span className="font-mono text-fg-2">{ids.map(d => d.id).join(', ')}</span>
        </p>
      )}
      {!installed && module.installed && module.installedVersion && (
        <p className="text-2xs text-fg-3">In node_modules {module.installedVersion}</p>
      )}
    </li>
  );
}
