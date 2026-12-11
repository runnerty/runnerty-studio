import { useMemo } from 'react';
import { Bell, Circle, CircleCheck, Cog, Package, Zap } from 'lucide-react';
import type { ReactNode } from 'react';
import type { ModuleInfo, ModuleKind } from '../../../shared/api.ts';
import { Skeleton } from '../../ui/index.ts';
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
            <span className="tabular text-fg-3">{modules.filter(m => m.kind === kind).length}</span>
          </h3>
          <ul className={stacked ? 'grid grid-cols-2 gap-1.5' : 'flex flex-col gap-1.5'}>
            {modules
              .filter(m => m.kind === kind)
              .map(m => {
                const used = byType.get(m.type) ?? [];
                return (
                  <li key={m.name} className="flex min-w-0 items-center gap-2 rounded-control bg-tile px-2.5 py-1.5">
                    {used.length ? (
                      <CircleCheck
                        role="img"
                        aria-label="Declared in config.json"
                        className="size-3 shrink-0 text-accent-text"
                      />
                    ) : (
                      <Circle
                        role="img"
                        aria-label="Not declared in config.json"
                        className="size-3 shrink-0 text-fg-3"
                      />
                    )}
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

/** The Modules page lives in features/modules (installed, the official list, add and declare). */
export { ModulesPage } from '../modules/ModulesPage.tsx';
