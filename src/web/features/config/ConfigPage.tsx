import { useCallback, useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import { Bell, Cog, Redo2, RotateCcw, Save, Server, TriangleAlert, Undo2, Zap } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  KeyValue,
  Kbd,
  Skeleton,
  StatusDot,
  Tooltip
} from '../../ui/index.ts';
import type { CodeEditorHandle } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { useProject } from '../../client/queries.ts';
import { useDocuments, useFileText, useIsDirty } from '../../store/documents.ts';
import { useDiagnostics } from '../../store/project.ts';
import { readConfig, shortType, writtenValue } from '../../lib/config.ts';
import type { DeclaredModule } from '../../lib/config.ts';
import { locateDiagnostic } from '../../lib/locate.ts';
import { FileEditor } from '../editor/FileEditor.tsx';
import { ConflictBanner } from '../../app/ConflictBanner.tsx';
import { DiagnosticList } from '../problems/DiagnosticList.tsx';

function DeclaredList({
  title,
  icon,
  items,
  installed
}: {
  title: string;
  icon: ReactNode;
  items: DeclaredModule[];
  installed: Set<string>;
}) {
  return (
    <Card>
      <CardHeader title={title} icon={icon} actions={<Badge>{items.length}</Badge>} />
      {items.length ? (
        <ul className="flex flex-col gap-1.5 px-4 pb-4">
          {items.map(item => {
            const ok = installed.has(item.type);
            return (
              <li key={item.id} className="flex min-w-0 items-center gap-2 rounded-control bg-tile px-2.5 py-1.5">
                <StatusDot
                  status={ok ? 'end' : 'warning'}
                  size="xs"
                  label={ok ? 'Module installed' : 'Module not installed'}
                />
                <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{item.id}</span>
                <span className="truncate text-2xs text-fg-3" title={item.type}>
                  {shortType(item.type)}
                </span>
                {!ok && <Badge tone="warning">not installed</Badge>}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-4 pb-4 text-xs text-fg-3">None declared.</p>
      )}
    </Card>
  );
}

export function ConfigPage({ path }: { path?: string }) {
  const project = useProject();
  const status = useDocuments(s => s.status);
  const configFile = project.data?.configFile;
  const text = useFileText(configFile);
  const dirty = useIsDirty(configFile);
  const canUndo = useDocuments(s => s.past.length > 0);
  const canRedo = useDocuments(s => s.future.length > 0);
  const saving = useDocuments(s => s.saving);
  const { undo, redo, revert, save } = useDocuments.getState();
  const config = useMemo(() => readConfig(text), [text]);
  const installed = useMemo(() => new Set((project.data?.modules ?? []).map(m => m.type)), [project.data]);
  const diagnostics = useDiagnostics();
  const fileDiagnostics = diagnostics.filter(d => d.fileId === configFile);
  const editor = useRef<CodeEditorHandle>(null);
  const focus = useCallback((t: string) => (path ? locateDiagnostic(t, { path }, 'config') : null), [path]);

  if (project.isError) {
    return (
      <Page>
        <EmptyState
          tone="error"
          icon={<TriangleAlert />}
          title="Could not load the project"
          description={project.error.message}
        />
      </Page>
    );
  }
  const loading = !configFile || status !== 'ready';

  return (
    <Page>
      <PageHeader
        title="Config"
        description={
          configFile
            ? `${configFile}: modules, global values, queues and servers. Values are shown as written; @ENV is never resolved here.`
            : 'The config of the project.'
        }
        toolbar={
          <>
            <Tooltip content="Undo" keys="mod+z">
              <Button icon={<Undo2 />} disabled={!canUndo} onClick={() => undo()}>
                Undo
              </Button>
            </Tooltip>
            <Tooltip content="Redo" keys="mod+shift+z">
              <Button icon={<Redo2 />} disabled={!canRedo} onClick={() => redo()}>
                Redo
              </Button>
            </Tooltip>
            <Button icon={<RotateCcw />} disabled={!dirty} onClick={() => configFile && revert(configFile)}>
              Revert file
            </Button>
          </>
        }
        actions={
          <Button
            variant="primary"
            icon={<Save />}
            disabled={!dirty}
            loading={saving}
            onClick={() => void save()}
            trailing={<Kbd keys="mod+s" className="border-white/25 bg-white/10 text-white/80" />}
          >
            Save
          </Button>
        }
      />
      {loading ? (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
          {[0, 1, 2, 3].map(i => (
            <Skeleton key={i} className="h-40" />
          ))}
        </div>
      ) : (
        <>
          <ConflictBanner fileId={configFile} />
          {config.parseError && (
            <div
              role="alert"
              className="flex items-center gap-2.5 rounded-card border border-[color-mix(in_srgb,var(--rs-error)_30%,transparent)] bg-error-soft px-4 py-2.5 text-xs text-fg"
            >
              <TriangleAlert className="size-4 text-error" aria-hidden="true" />
              The text is not valid JSON ({config.parseError}). The summary shows nothing until it is.
            </div>
          )}
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
            <DeclaredList title="Executors" icon={<Cog />} items={config.executors} installed={installed} />
            <DeclaredList title="Notifiers" icon={<Bell />} items={config.notifiers} installed={installed} />
            <DeclaredList title="Triggers" icon={<Zap />} items={config.triggers} installed={installed} />
            <Card>
              <CardHeader title="Global values" actions={<Badge>{config.globalValues.length}</Badge>} />
              <div className="px-4 pb-3">
                {config.globalValues.length ? (
                  <KeyValue
                    labelWidth="w-32"
                    items={config.globalValues.map(g => ({
                      key: g.key,
                      label: <span className="font-mono">{g.key}</span>,
                      value: writtenValue(g.value),
                      mono: true
                    }))}
                  />
                ) : (
                  <p className="text-xs text-fg-3">None.</p>
                )}
              </div>
            </Card>
          </div>
          <div className="grid grid-cols-1 gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <div className="flex flex-col gap-3">
              <Card>
                <CardHeader
                  title="Queues"
                  description="general.queues.concurrency"
                  actions={<Badge>{config.queues.length}</Badge>}
                />
                <div className="px-4 pb-3">
                  {config.queues.length ? (
                    <KeyValue
                      items={config.queues.map(q => ({
                        key: q.name,
                        label: <span className="font-mono">{q.name}</span>,
                        value: `${writtenValue(q.limit)} at a time`
                      }))}
                    />
                  ) : (
                    <p className="text-xs text-fg-3">No queue limits.</p>
                  )}
                </div>
              </Card>
              <Card>
                <CardHeader
                  title="Servers"
                  icon={<Server />}
                  description="general.servers, as written"
                  actions={<Badge>{config.servers.length}</Badge>}
                />
                <div className="flex flex-col gap-2 px-4 pb-4">
                  {config.servers.length ? (
                    config.servers.map((s, i) => (
                      <div key={i} className="rounded-control bg-tile px-3 py-1.5">
                        <KeyValue
                          labelWidth="w-20"
                          items={Object.entries(s).map(([k, v]) => ({ key: k, value: writtenValue(v), mono: true }))}
                        />
                      </div>
                    ))
                  ) : (
                    <p className="text-xs text-fg-3">No servers.</p>
                  )}
                </div>
              </Card>
              <Card>
                <CardHeader
                  title="Problems in this file"
                  actions={
                    <Badge tone={fileDiagnostics.some(d => d.level === 'error') ? 'error' : 'neutral'}>
                      {fileDiagnostics.length}
                    </Badge>
                  }
                />
                {fileDiagnostics.length ? (
                  <div className="border-t border-line">
                    <DiagnosticList
                      diagnostics={fileDiagnostics}
                      onSelect={d => {
                        if (!text) return;
                        const at = locateDiagnostic(text, d, 'config');
                        if (at) editor.current?.select(at.from, at.to);
                      }}
                    />
                  </div>
                ) : (
                  <p className="px-4 pb-4 text-xs text-fg-3">runnerty validate has nothing to say about it.</p>
                )}
              </Card>
            </div>
            <Card className="flex h-[720px] flex-col overflow-hidden">
              <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
                <h2 className="text-xs font-semibold text-fg">JSON</h2>
                <span className="font-mono text-2xs text-fg-3">{configFile}</span>
                {dirty && <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>unsaved</Badge>}
              </div>
              <div className="min-h-0 flex-1">
                <FileEditor
                  fileId={configFile}
                  label="JSON of config.json"
                  focus={focus}
                  handle={editor}
                  conflictBanner={false}
                />
              </div>
            </Card>
          </div>
        </>
      )}
    </Page>
  );
}
