import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { FileJson, Redo2, RotateCcw, Save, TriangleAlert, Undo2 } from 'lucide-react';
import { isObject, valueAt } from '../../../shared/jsonedit.ts';
import type { Diagnostic } from '../../../shared/api.ts';
import { Button, Card, EmptyState, Kbd, Skeleton, Tooltip, cn } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { ConflictBanner } from '../../app/ConflictBanner.tsx';
import { useProject } from '../../client/queries.ts';
import { useDocuments, useIsDirty } from '../../store/documents.ts';
import { ExprScopeProvider, type ExprScope } from '../expr/index.ts';
import { FormEnvProvider } from '../forms/index.ts';
import { DiagnosticRow } from '../problems/DiagnosticList.tsx';
import { DeclarationsSection } from './Declarations.tsx';
import { DefaultsSection } from './Defaults.tsx';
import { CalendarsSection, FilesSection, QueuesSection, SchedulerSection } from './Engine.tsx';
import { GlobalValuesSection } from './GlobalValues.tsx';
import { ConfigProvider, fieldDiagnostics, useConfigModel, type ConfigModel } from './model.tsx';
import { ApiSection, ServersSection } from './Network.tsx';
import { JsonSection, OtherSection } from './Other.tsx';
import { ReadOnlyBanner } from './parts.tsx';
import { SECTIONS, groupLabel, isSectionId, sectionLabel, sectionOfPath, type SectionId } from './sections.ts';
import { useT } from '../../i18n/index.ts';

interface Location {
  section: SectionId;
  /** The selected declaration of executors / notifiers / triggers. */
  item?: string;
}

/** `#executors/mysql_shop` → { section, item }; a `?path=` (a diagnostic) picks the section of that path. */
function initialLocation(path: string | undefined): Location {
  if (path) return { section: sectionOfPath(path) ?? 'json' };
  const [section, item] = window.location.hash.slice(1).split('/');
  if (section && isSectionId(section)) return { section, item: item ? decodeURIComponent(item) : undefined };
  return { section: 'executors' };
}

/**
 * The Config page: config.json as forms, one section at a time (executors, notifiers, triggers, global values,
 * defaults, queues, scheduler, calendars, files & isolation, servers, API, other), and its JSON. Every field
 * writes through the model operations and the editor bridge: one undo history, saved with the rest.
 */
export function ConfigPage({ path }: { path?: string }) {
  const t = useT('config');
  const project = useProject();
  const status = useDocuments(s => s.status);
  const model = useConfigModel();
  const [location, setLocation] = useState<Location>(() => initialLocation(path));
  const [focusPath, setFocusPath] = useState<string | undefined>(path);

  const go = useCallback((section: SectionId, item?: string) => {
    setLocation({ section, item });
    const hash = `#${section}${item ? `/${encodeURIComponent(item)}` : ''}`;
    window.history.replaceState(null, '', `/config${hash}`);
  }, []);
  const openPath = useCallback(
    (target: string) => {
      go(sectionOfPath(target) ?? 'json');
      setFocusPath(target);
    },
    [go]
  );
  useEffect(() => {
    if (path) openPath(path);
  }, [path, openPath]);
  // Back / forward, or a link to another section of this page: read the hash again.
  useEffect(() => {
    const onPop = () => {
      if (window.location.pathname !== '/config') return;
      const next = initialLocation(new URLSearchParams(window.location.search).get('path') ?? undefined);
      setLocation(current => (current.section === next.section && current.item === next.item ? current : next));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  if (project.isError)
    return (
      <Page>
        <EmptyState
          tone="error"
          icon={<TriangleAlert />}
          title={t('page.loadError')}
          description={project.error.message}
        />
      </Page>
    );

  return (
    <Page>
      <ConfigHeader fileId={model?.fileId ?? project.data?.configFile} />
      {status !== 'ready' || !project.data ? (
        <div className="grid grid-cols-[188px_minmax(0,1fr)] gap-6">
          <Skeleton className="h-96" />
          <Skeleton className="h-96" />
        </div>
      ) : !model ? (
        <Card>
          <EmptyState
            icon={<FileJson />}
            title={t('page.noConfig.title')}
            description={t('page.noConfig.description')}
          />
        </Card>
      ) : (
        <ConfigProvider value={model}>
          <ConfigBody model={model} location={location} go={go} focusPath={focusPath} openPath={openPath} />
        </ConfigProvider>
      )}
    </Page>
  );
}

function ConfigHeader({ fileId }: { fileId: string | undefined }) {
  const t = useT('config');
  const app = useT('app');
  const common = useT('common');
  const dirty = useIsDirty(fileId);
  const canUndo = useDocuments(s => s.past.length > 0);
  const canRedo = useDocuments(s => s.future.length > 0);
  const saving = useDocuments(s => s.saving);
  const pending = useDocuments(s => Object.keys(s.drafts).length + Object.keys(s.removed).length);
  const { undo, redo, revert, save } = useDocuments.getState();
  return (
    <PageHeader
      title={app('page.config')}
      description={t('page.description', { file: fileId ?? 'config.json' })}
      toolbar={
        <>
          <Tooltip content={common('action.undo')} keys="mod+z">
            <Button icon={<Undo2 />} disabled={!canUndo} onClick={() => undo()}>
              {common('action.undo')}
            </Button>
          </Tooltip>
          <Tooltip content={common('action.redo')} keys="mod+shift+z">
            <Button icon={<Redo2 />} disabled={!canRedo} onClick={() => redo()}>
              {common('action.redo')}
            </Button>
          </Tooltip>
          <Button icon={<RotateCcw />} disabled={!dirty} onClick={() => fileId && revert(fileId)}>
            {t('page.revertFile')}
          </Button>
        </>
      }
      actions={
        <Button
          variant="primary"
          icon={<Save />}
          disabled={pending === 0}
          loading={saving}
          onClick={() => void save()}
          trailing={<Kbd keys="mod+s" className="border-accent-fg/25 bg-accent-fg/10 text-accent-fg/80" />}
        >
          {common('action.save')}
        </Button>
      }
    />
  );
}

function ConfigBody({
  model,
  location,
  go,
  focusPath,
  openPath
}: {
  model: ConfigModel;
  location: Location;
  go: (section: SectionId, item?: string) => void;
  focusPath: string | undefined;
  openPath: (path: string) => void;
}) {
  const t = useT('config');
  const { config, diagnostics, fileId, parseError, editor } = model;
  const envNames = useProject().data?.env.names;
  const formEnv = useMemo(
    () => ({ disabled: !model.writable, diagnostics: fieldDiagnostics(diagnostics), scope: `${fileId}#config` }),
    [model.writable, diagnostics, fileId]
  );
  const scope = useMemo<ExprScope>(() => {
    const names = (envNames ?? []).map(entry => entry.name);
    return {
      chainId: null,
      envNames: names,
      items: [
        ...editor.project.config.globalValues.map(value => ({
          text: `@GV(${value.name})`,
          detail: t('scope.globalValue'),
          section: 'Values' as const
        })),
        ...names.map(name => ({ text: `@ENV(${name})`, detail: '.env', section: 'Environment' as const }))
      ]
    };
  }, [editor.project, envNames, t]);
  const bySection = useMemo(() => {
    const map = new Map<SectionId, Diagnostic[]>();
    for (const d of diagnostics) {
      const section = sectionOfPath(d.path) ?? 'other';
      map.set(section, [...(map.get(section) ?? []), d]);
    }
    return map;
  }, [diagnostics]);
  const counts = useMemo(() => (parseError ? {} : sectionCounts(config)), [config, parseError]);
  const section = location.section;
  const content = useRef<HTMLDivElement>(null);

  // Focus a path (a diagnostic, a use in the defaults): the field when it is shown, else the closest card.
  useEffect(() => {
    if (!focusPath) return;
    const timer = window.setTimeout(() => {
      const root = content.current;
      if (!root) return;
      let target: Element | null = null;
      let probe = focusPath;
      while (probe && !target) {
        target = root.querySelector(`[data-field-path="${CSS.escape(probe)}"]`);
        const cut = Math.max(probe.lastIndexOf('.'), probe.lastIndexOf('['));
        probe = cut > 0 ? probe.slice(0, cut) : '';
      }
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.animate(
        [
          { boxShadow: '0 0 0 2px var(--rs-focus)', backgroundColor: 'var(--rs-accent-soft)' },
          { boxShadow: '0 0 0 2px transparent', backgroundColor: 'transparent' }
        ],
        { duration: 1600, easing: 'ease-out' }
      );
    }, 120);
    return () => window.clearTimeout(timer);
  }, [focusPath, section]);

  return (
    <FormEnvProvider value={formEnv}>
      <ExprScopeProvider scope={scope}>
        <ConflictBanner fileId={fileId} />
        {parseError ? (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-card border border-[color-mix(in_srgb,var(--rs-error)_30%,transparent)] bg-error-soft px-4 py-2.5 text-xs text-fg"
          >
            <TriangleAlert className="size-4 shrink-0 text-error" aria-hidden="true" />
            <span className="flex-1">{t('parse.banner', { error: parseError })}</span>
            {section !== 'json' && (
              <Button size="sm" icon={<FileJson />} onClick={() => go('json')}>
                {t('parse.openJson')}
              </Button>
            )}
          </div>
        ) : (
          !editor.writable && (
            <ReadOnlyBanner
              reason={
                editor.file.readOnlyReason
                  ? t('page.readOnlyReason', { reason: editor.file.readOnlyReason })
                  : t('page.readOnly')
              }
            />
          )
        )}
        <div className="grid grid-cols-1 items-start gap-6 md:grid-cols-[188px_minmax(0,1fr)]">
          <SectionNav current={section} counts={counts} problems={bySection} onGo={id => go(id)} />
          <div ref={content} className="min-w-0" key={section}>
            {section !== 'json' && !parseError && (
              <SectionProblems
                diagnostics={bySection.get(section) ?? []}
                container={content}
                revision={config}
                onSelect={d => (d.path ? openPath(d.path) : go('json'))}
              />
            )}
            {parseError && section !== 'json' ? (
              <Card>
                <EmptyState
                  compact
                  icon={<FileJson />}
                  title={t('parse.empty.title')}
                  description={t('parse.empty.description')}
                  actions={
                    <Button size="sm" icon={<FileJson />} onClick={() => go('json')}>
                      {t('parse.openJson')}
                    </Button>
                  }
                />
              </Card>
            ) : section === 'executors' || section === 'notifiers' || section === 'triggers' ? (
              <DeclarationsSection
                kind={section === 'executors' ? 'executor' : section === 'notifiers' ? 'notifier' : 'trigger'}
                item={location.item}
                onItem={item => go(section, item)}
                onConfigPath={openPath}
              />
            ) : section === 'global-values' ? (
              <GlobalValuesSection />
            ) : section === 'defaults' ? (
              <DefaultsSection />
            ) : section === 'queues' ? (
              <QueuesSection />
            ) : section === 'scheduler' ? (
              <SchedulerSection />
            ) : section === 'calendars' ? (
              <CalendarsSection />
            ) : section === 'files' ? (
              <FilesSection />
            ) : section === 'servers' ? (
              <ServersSection />
            ) : section === 'api' ? (
              <ApiSection />
            ) : section === 'other' ? (
              <OtherSection />
            ) : (
              <JsonSection path={focusPath} />
            )}
          </div>
        </div>
      </ExprScopeProvider>
    </FormEnvProvider>
  );
}

/** How many items each section has (shown in the navigation). */
function sectionCounts(config: Record<string, unknown>): Partial<Record<SectionId, number>> {
  const length = (value: unknown) => (Array.isArray(value) ? value.length : undefined);
  const keys = (value: unknown) => (isObject(value) ? Object.keys(value).length : undefined);
  const globals = config.global_values;
  const groups = (Array.isArray(globals) ? globals : isObject(globals) ? [globals] : []).flatMap(item =>
    isObject(item) ? Object.values(item) : []
  );
  return {
    executors: length(config.executors),
    notifiers: length(config.notifiers),
    triggers: length(config.triggers),
    'global-values': groups.reduce<number>((sum, group) => sum + (isObject(group) ? Object.keys(group).length : 1), 0),
    queues: keys(valueAt(config, ['general', 'queues', 'concurrency'])),
    servers: length(valueAt(config, ['general', 'servers'])),
    calendars: keys(valueAt(config, ['general', 'calendars']))
  };
}

function SectionNav({
  current,
  counts,
  problems,
  onGo
}: {
  current: SectionId;
  counts: Partial<Record<SectionId, number>>;
  problems: Map<SectionId, Diagnostic[]>;
  onGo: (section: SectionId) => void;
}) {
  const t = useT('config');
  const common = useT('common');
  const groups = [...new Set(SECTIONS.map(section => section.group))];
  return (
    <nav aria-label={t('page.nav')} className="flex flex-col gap-4 md:sticky md:top-4">
      {groups.map(group => (
        <div key={group}>
          <h2 className="mb-1 px-2.5 text-2xs font-medium text-fg-3">{groupLabel(group)}</h2>
          <ul className="flex flex-col gap-px">
            {SECTIONS.filter(section => section.group === group).map(section => {
              const active = section.id === current;
              const list = problems.get(section.id) ?? [];
              const level = list.some(d => d.level === 'error')
                ? 'error'
                : list.some(d => d.level === 'warning')
                  ? 'warning'
                  : list.length
                    ? 'info'
                    : null;
              const count = counts[section.id];
              return (
                <li key={section.id}>
                  <a
                    href={`/config#${section.id}`}
                    aria-current={active ? 'page' : undefined}
                    onClick={event => {
                      event.preventDefault();
                      onGo(section.id);
                    }}
                    className={cn(
                      'flex h-8 items-center gap-2 rounded-control px-2.5 text-[13px] transition-colors duration-(--rs-fast)',
                      active ? 'bg-tile-hover font-medium text-fg' : 'text-fg-2 hover:bg-tile hover:text-fg'
                    )}
                  >
                    <span className="min-w-0 flex-1 truncate">{sectionLabel(section.id)}</span>
                    {level && (
                      <span
                        role="img"
                        aria-label={common('count.problems', { count: list.length })}
                        title={common('count.problems', { count: list.length })}
                        className={cn(
                          'size-1.5 rounded-full',
                          level === 'error' ? 'bg-error' : level === 'warning' ? 'bg-warning' : 'bg-info'
                        )}
                      />
                    )}
                    {count !== undefined && <span className="tabular text-2xs text-fg-3">{count}</span>}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/**
 * Diagnostics of the section that no field shows (no path, or a field that is not on screen: under "More
 * options", inside a JSON value). Fields show their own.
 */
function SectionProblems({
  diagnostics,
  container,
  revision,
  onSelect
}: {
  diagnostics: Diagnostic[];
  container: RefObject<HTMLDivElement | null>;
  /** Changes when what is on screen may have changed (the config object). */
  revision: unknown;
  onSelect: (d: Diagnostic) => void;
}) {
  const t = useT('config');
  const [unplaced, setUnplaced] = useState<Diagnostic[]>([]);
  // After the section renders (the fields on screen are known only then), and again when the config changes.
  useEffect(() => {
    const root = container.current;
    const next = diagnostics.filter(d => !d.path || !root?.querySelector(`[data-field-path="${CSS.escape(d.path)}"]`));
    setUnplaced(current => (current.length === next.length && current.every((d, i) => d === next[i]) ? current : next));
  }, [diagnostics, container, revision]);
  if (unplaced.length === 0) return null;
  return (
    <Card className="mb-4 overflow-hidden">
      <header className="flex items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="text-xs font-semibold text-fg">{t('problems.title')}</h3>
        <span className="text-2xs text-fg-3">{t('problems.source')}</span>
      </header>
      <ul className="divide-y divide-line border-t border-line">
        {unplaced.map((d, index) => (
          <li key={`${d.code}:${d.path}:${index}`}>
            <DiagnosticRow diagnostic={d} onSelect={onSelect} />
          </li>
        ))}
      </ul>
    </Card>
  );
}
