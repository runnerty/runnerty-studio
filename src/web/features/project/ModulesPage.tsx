import { useMemo } from 'react';
import { Bell, Cog, Package, TriangleAlert, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModuleInfo, ModuleKind } from '../../../shared/api.ts';
import {
  Badge,
  Card,
  CardHeader,
  EmptyState,
  Skeleton,
  StatusDot,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { useProject } from '../../client/queries.ts';
import { useFileText } from '../../store/documents.ts';
import { readConfig } from '../../lib/config.ts';
import type { DeclaredModule } from '../../lib/config.ts';

const kindLabel: Record<ModuleKind, string> = {
  executor: 'Executors',
  notifier: 'Notifiers',
  trigger: 'Triggers',
  unknown: 'Other'
};
const kindIcon: Record<ModuleKind, ReactNode> = {
  executor: <Cog />,
  notifier: <Bell />,
  trigger: <Zap />,
  unknown: <Package />
};

/** Declarations of config.json (executors, notifiers, triggers), by `type`. */
function useDeclarations(): { byType: Map<string, DeclaredModule[]>; all: (DeclaredModule & { kind: ModuleKind })[] } {
  const project = useProject();
  const text = useFileText(project.data?.configFile);
  return useMemo(() => {
    const config = readConfig(text);
    const all = [
      ...config.executors.map(d => ({ ...d, kind: 'executor' as const })),
      ...config.notifiers.map(d => ({ ...d, kind: 'notifier' as const })),
      ...config.triggers.map(d => ({ ...d, kind: 'trigger' as const }))
    ];
    const byType = new Map<string, DeclaredModule[]>();
    for (const d of all) byType.set(d.type, [...(byType.get(d.type) ?? []), d]);
    return { byType, all };
  }, [text]);
}

function shortName(module: ModuleInfo): string {
  return module.name.replace(/^@runnerty\/(executor|notifier|trigger)-/, '');
}

/** Installed modules in three columns by kind (Overview) or with their declarations. */
export function ModulesByKind({ compact, stacked }: { compact?: boolean; stacked?: boolean }) {
  const project = useProject();
  const { byType } = useDeclarations();
  if (project.isLoading) return <Skeleton className="h-32" />;
  if (project.isError) return <p className="text-xs text-fg-3">The project information could not be loaded.</p>;
  const modules = project.data?.modules ?? [];
  if (!modules.length) return <p className="text-xs text-fg-3">No Runnerty module is installed in node_modules.</p>;
  const kinds = (['executor', 'notifier', 'trigger', 'unknown'] as const).filter(k => modules.some(m => m.kind === k));
  return (
    <div
      className="grid gap-3"
      style={{ gridTemplateColumns: stacked ? '1fr' : `repeat(${kinds.length}, minmax(0, 1fr))` }}
    >
      {kinds.map(kind => (
        <div key={kind} className="min-w-0">
          <h3 className="mb-2 flex items-center gap-1.5 text-2xs font-medium text-fg-3 [&_svg]:size-3">
            {kindIcon[kind]}
            {kindLabel[kind]}
            <span className="tabular text-fg-4">{modules.filter(m => m.kind === kind).length}</span>
          </h3>
          <ul className={stacked ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col gap-1.5'}>
            {modules
              .filter(m => m.kind === kind)
              .map(m => {
                const used = byType.get(m.type) ?? [];
                return (
                  <li key={m.name} className="flex min-w-0 items-center gap-2 rounded-control bg-tile px-2.5 py-1.5">
                    <StatusDot
                      status={used.length ? 'accent' : 'neutral'}
                      size="xs"
                      label={used.length ? 'Declared in config.json' : 'Not declared in config.json'}
                    />
                    <span
                      className="min-w-0 flex-1 truncate text-xs font-medium text-fg"
                      title={`${m.name} ${m.version}`}
                    >
                      {shortName(m)}
                    </span>
                    {!compact && used.length > 0 && (
                      <span className="truncate font-mono text-2xs text-fg-3">{used.map(u => u.id).join(', ')}</span>
                    )}
                    {!stacked && <span className="font-mono text-[10.5px] text-fg-3">{m.version}</span>}
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
    </div>
  );
}

export function ModulesPage() {
  const project = useProject();
  const { byType, all } = useDeclarations();
  const modules = project.data?.modules ?? [];
  const missing = all.filter(d => d.type && !modules.some(m => m.type === d.type));
  return (
    <Page>
      <PageHeader
        title="Modules"
        description="Executors, notifiers and triggers installed in the project, and where config.json declares them."
      />
      {missing.length > 0 && (
        <Card className="border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)]">
          <CardHeader
            icon={<TriangleAlert className="text-warning" />}
            title={
              missing.length === 1
                ? 'A declared module is not installed'
                : `${missing.length} declared modules are not installed`
            }
            description="config.json uses these types, but node_modules has no module for them. Install them in the project."
          />
          <ul className="flex flex-wrap gap-1.5 px-4 pb-4">
            {missing.map(d => (
              <Badge key={d.id} tone="warning" mono>
                {d.id}: {d.type}
              </Badge>
            ))}
          </ul>
        </Card>
      )}
      <Card>
        <CardHeader
          title="Installed"
          description="Found in node_modules, each with its schema.json."
          actions={<Badge>{modules.length}</Badge>}
        />
        {project.isLoading ? (
          <div className="px-4 pb-4">
            <Skeleton className="h-40" />
          </div>
        ) : project.isError ? (
          <EmptyState
            compact
            tone="error"
            icon={<TriangleAlert />}
            title="Could not load the modules"
            description={project.error.message}
          />
        ) : modules.length === 0 ? (
          <EmptyState
            compact
            icon={<Package />}
            title="No modules installed"
            description="Install @runnerty modules in the project to use them."
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Package</Th>
                <Th>Kind</Th>
                <Th>Type in config.json</Th>
                <Th>Declared as</Th>
                <Th>Schema</Th>
                <Th align="right">Version</Th>
              </tr>
            </THead>
            <TBody>
              {modules.map(m => {
                const used = byType.get(m.type) ?? [];
                return (
                  <Tr key={m.name}>
                    <Td className="font-medium text-fg">{m.name}</Td>
                    <Td>
                      <span className="flex items-center gap-1.5 capitalize [&_svg]:size-3.5 [&_svg]:text-fg-3">
                        {kindIcon[m.kind]}
                        {m.kind}
                      </span>
                    </Td>
                    <Td mono>{m.type}</Td>
                    <Td>
                      {used.length ? (
                        <div className="flex flex-wrap gap-1">
                          {used.map(u => (
                            <Badge key={u.id} mono>
                              {u.id}
                            </Badge>
                          ))}
                        </div>
                      ) : (
                        <span className="text-fg-4">not declared</span>
                      )}
                    </Td>
                    <Td className="text-2xs">
                      {[m.schema.config && 'config', m.schema.params && 'params'].filter(Boolean).join(' · ') || (
                        <span className="text-fg-4">—</span>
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
    </Page>
  );
}
