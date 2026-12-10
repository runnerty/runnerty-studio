import { useMemo, useRef, useState } from 'react';
import { PenLine, Trash2 } from 'lucide-react';
import { parsePathString, type JsonPath } from '../../../shared/jsonedit.ts';
import type { ContainerNode, GraphNode, ProcessNode } from '../../../shared/model/index.ts';
import { Badge, Chip, IconButton, Tabs, TabsContent, TabsList, TabsTrigger, Tooltip } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { ExprScopeProvider, buildScope, useEnvNames } from '../expr/index.ts';
import {
  DiagnosticNote,
  FieldFrame,
  FormEnvProvider,
  OtherProperties,
  TextWidget,
  type FieldDiagnostic
} from '../forms/index.ts';
import { DeleteDialog, RenameDialog } from './dialogs.tsx';
import { useInspectorFormEnv } from './env.tsx';
import { ForEachSection } from './ForEachSection.tsx';
import { JsonTab } from './JsonTab.tsx';
import {
  ElementProvider,
  inheritedNotifications,
  inheritedValue,
  makeSetter,
  relativePath,
  useElement,
  useElementDiagnostics
} from './model.ts';
import { NotificationsEditor, PROCESS_EVENTS } from './NotificationsEditor.tsx';
import { LinkButton, Muted, ReadOnlyNote, Section } from './parts.tsx';
import { DataTab } from './process/DataTab.tsx';
import { ExecTab } from './process/ExecTab.tsx';
import { ConditionField, DependsOn, FlowFields } from './process/FlowTab.tsx';
import { processTabFor, useFocusField } from './useFocusField.ts';

type ElementNode = ProcessNode | ContainerNode;

/** Where a process sits, in words. */
export function placementText(node: ElementNode, nodes: GraphNode[]): string {
  if (node.kind === 'container')
    return `each row of ${node.forEach.from ?? '?'} · ${node.children.length} ${node.children.length === 1 ? 'process' : 'processes'}`;
  if (node.perRow) return `one per row of ${node.perRow.from ?? '?'}`;
  if (node.parent) {
    const parent = nodes.find(other => other.key === node.parent);
    return `row of ${parent && parent.kind !== 'start' ? parent.id : node.parent}`;
  }
  if (node.placement.kind === 'sequence') return `step ${node.step} of the sequence`;
  return 'main';
}

/** A process, a row process, a for_each with its own exec, or a for_each container. */
export function ProcessInspector({
  editor,
  node,
  focusPath,
  focusTick
}: {
  editor: ChainEditor;
  node: ElementNode;
  focusPath: JsonPath | null;
  focusTick: number;
}) {
  const base = relativePath(editor, node);
  const diagnostics = useElementDiagnostics(editor, node);
  const envNames = useEnvNames();
  const scope = useMemo(
    () => buildScope(editor.project, editor.graph, node.key, envNames, editor.doc.text),
    [editor.project, editor.graph, node.key, envNames, editor.doc.text]
  );
  const element = { editor, base, value: node.value, set: makeSetter(editor, base) };
  const formEnv = useInspectorFormEnv(editor, node, diagnostics, `${editor.file.id}#${node.key}`);
  const isContainer = node.kind === 'container';
  const tabs = isContainer
    ? ['general', 'flow', 'notify', 'json']
    : ['general', 'exec', 'flow', 'data', 'notify', 'json'];
  const [tab, setTab] = useState(() => {
    const wanted = processTabFor(focusPath);
    return wanted && tabs.includes(wanted) ? wanted : node.kind === 'process' && !node.perRow ? 'exec' : 'general';
  });
  const [lastTick, setLastTick] = useState(focusTick);
  const [jsonFocus, setJsonFocus] = useState<{ path: JsonPath; tick: number } | null>(null);
  if (focusTick !== lastTick) {
    setLastTick(focusTick);
    const wanted = processTabFor(focusPath);
    if (wanted) setTab(tabs.includes(wanted) ? wanted : 'json');
    if (wanted === 'json' && focusPath) setJsonFocus({ path: focusPath, tick: focusTick });
  }
  const root = useRef<HTMLDivElement>(null);
  useFocusField(root, focusPath, focusTick, tab);
  const editJson = (path: JsonPath) => {
    setTab('json');
    setJsonFocus({ path, tick: Date.now() });
  };
  const disabledReason = editor.writable ? undefined : (editor.file.readOnlyReason ?? 'This file is read only.');

  return (
    <ElementProvider value={element}>
      <FormEnvProvider value={formEnv}>
        <ExprScopeProvider scope={scope}>
          <div ref={root} className="flex min-h-0 flex-1 flex-col">
            <Header editor={editor} node={node} diagnostics={diagnostics} />
            {disabledReason && <ReadOnlyNote reason={disabledReason} />}
            <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
              <TabsList
                variant="line"
                className="sticky top-0 z-10 shrink-0 gap-3.5 bg-card px-3.5"
                aria-label="Sections"
              >
                <TabsTrigger value="general">General</TabsTrigger>
                {!isContainer && <TabsTrigger value="exec">Exec</TabsTrigger>}
                <TabsTrigger value="flow">Flow</TabsTrigger>
                {!isContainer && <TabsTrigger value="data">Data</TabsTrigger>}
                <TabsTrigger value="notify">Notify</TabsTrigger>
                <TabsTrigger value="json">JSON</TabsTrigger>
              </TabsList>
              <div className="min-h-0 flex-1 overflow-y-auto" data-inspector-scroll>
                <TabsContent value="general">
                  <GeneralTab node={node} diagnostics={diagnostics} onFocus={editJson} />
                </TabsContent>
                {!isContainer && (
                  <TabsContent value="exec">
                    <ExecTab />
                  </TabsContent>
                )}
                <TabsContent value="flow">
                  <FlowTab node={node} onEditJson={editJson} />
                </TabsContent>
                {!isContainer && (
                  <TabsContent value="data">
                    <DataTab processId={node.id} onEditJson={editJson} />
                  </TabsContent>
                )}
                <TabsContent value="notify">
                  <NotificationsEditor
                    path={['notifications']}
                    events={PROCESS_EVENTS}
                    inherited={inheritedNotifications(editor.project, editor.chain.value, 'process')}
                  />
                </TabsContent>
                <TabsContent value="json" className="flex min-h-full flex-col">
                  <JsonTab focus={jsonFocus} />
                </TabsContent>
              </div>
            </Tabs>
          </div>
        </ExprScopeProvider>
      </FormEnvProvider>
    </ElementProvider>
  );
}

function Header({
  editor,
  node,
  diagnostics
}: {
  editor: ChainEditor;
  node: ElementNode;
  diagnostics: FieldDiagnostic[];
}) {
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const executor = node.kind === 'process' ? node.executor : undefined;
  const errors = diagnostics.filter(d => d.level === 'error').length;
  const warnings = diagnostics.length - errors;
  const parent = node.kind === 'process' && node.parent ? node.parent : null;
  return (
    <div className="flex shrink-0 flex-col gap-1.5 px-3.5 pt-3.5 pb-2.5">
      <div className="flex items-center gap-1">
        <h2 className="min-w-0 truncate font-mono text-[13px] font-semibold text-fg" title={node.id}>
          {node.id || '(no id)'}
        </h2>
        <IconButton
          size="sm"
          label={`Rename ${node.id}`}
          icon={<PenLine />}
          onClick={() => setRenaming(true)}
          disabled={!editor.writable}
          className="size-6"
        />
        <div className="ml-auto flex items-center gap-1">
          {errors > 0 && (
            <Badge tone="error">
              {errors} {errors === 1 ? 'error' : 'errors'}
            </Badge>
          )}
          {warnings > 0 && <Badge tone="warning">{warnings}</Badge>}
          <IconButton
            size="sm"
            label={`Delete ${node.id}`}
            icon={<Trash2 />}
            onClick={() => setDeleting(true)}
            disabled={!editor.writable}
            className="size-6 hover:text-error"
          />
        </div>
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-2xs text-fg-3">
        {executor?.id && (
          <Tooltip content={executor.type ?? 'Not declared in config.json'}>
            <span>
              <Badge mono tone={executor.type === null ? 'error' : 'neutral'}>
                {executor.id}
              </Badge>
            </span>
          </Tooltip>
        )}
        {node.kind === 'container' && <Badge tone="accent">for_each</Badge>}
        {parent ? (
          <Chip
            className="h-5 pl-2 text-2xs"
            onClick={() =>
              editor.chain.id && useEditorSelection.getState().select(editor.chain.id, { kind: 'node', key: parent })
            }
          >
            {placementText(node, editor.graph.nodes)}
          </Chip>
        ) : (
          <span>{placementText(node, editor.graph.nodes)}</span>
        )}
        {node.name && <span className="min-w-0 truncate text-fg-2">· {node.name}</span>}
      </div>
      <RenameDialog editor={editor} nodeKey={node.key} currentId={node.id} open={renaming} onOpenChange={setRenaming} />
      <DeleteDialog editor={editor} nodeKey={node.key} currentId={node.id} open={deleting} onOpenChange={setDeleting} />
    </div>
  );
}

function GeneralTab({
  node,
  diagnostics,
  onFocus
}: {
  node: ElementNode;
  diagnostics: FieldDiagnostic[];
  onFocus: (path: JsonPath) => void;
}) {
  const { editor, value, set } = useElement();
  const select = (key: string) =>
    editor.chain.id && useEditorSelection.getState().select(editor.chain.id, { kind: 'node', key });
  return (
    <>
      {diagnostics.length > 0 && (
        <Section title="Problems">
          {diagnostics.map(d => (
            <DiagnosticNote
              key={`${d.path}:${d.code}:${d.message}`}
              diagnostic={d}
              action={
                d.path ? (
                  <LinkButton
                    onClick={() => {
                      if (!editor.chain.id) return;
                      useEditorSelection
                        .getState()
                        .select(editor.chain.id, { kind: 'node', key: node.key }, parsePathString(d.path));
                    }}
                  >
                    Show {d.path}
                  </LinkButton>
                ) : undefined
              }
            />
          ))}
        </Section>
      )}
      <Section title="Process">
        <FieldFrame label="Name" path={['name']} help="A label; the id is used when it has none.">
          {ids => (
            <TextWidget
              label="Name"
              labelledBy={ids.labelId}
              value={typeof value.name === 'string' ? value.name : undefined}
              placeholder={node.id}
              onChange={next => set(['name'], next)}
              removeWhenEmpty
            />
          )}
        </FieldFrame>
        <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-y-1.5 text-xs">
          <span className="text-fg-3">Id</span>
          <code className="truncate font-mono text-fg">{node.id}</code>
          <span className="text-fg-3">Where</span>
          <span className="text-fg-2">{placementText(node, editor.graph.nodes)}</span>
          <span className="text-fg-3">File</span>
          <code className="truncate font-mono text-2xs text-fg-2">{editor.file.id}</code>
        </div>
      </Section>
      {(node.kind === 'container' || (node.kind === 'process' && node.perRow)) && (
        <ForEachSection nodeKey={node.key} nodes={editor.graph.nodes} />
      )}
      {node.kind === 'container' && (
        <Section title="Row processes" description="Each row runs them as a chain of their own.">
          {node.children.length === 0 && <Muted>None yet.</Muted>}
          <div className="flex flex-wrap gap-1.5">
            {node.children.map(child => (
              <Chip key={child} className="font-mono" onClick={() => select(child)}>
                {child.slice(node.key.length + 1)}
              </Chip>
            ))}
          </div>
        </Section>
      )}
      {node.otherKeys.length > 0 && (
        <Section title="Other properties">
          <OtherProperties
            value={value}
            keys={node.otherKeys}
            path={[]}
            onSet={set}
            label="Properties without a form (JSON)"
          />
          <LinkButton onClick={() => onFocus([node.otherKeys[0]])}>Open in JSON</LinkButton>
        </Section>
      )}
    </>
  );
}

function FlowTab({ node, onEditJson }: { node: ElementNode; onEditJson: (path: JsonPath) => void }) {
  const { editor } = useElement();
  const queues = editor.project.config.queues.map(queue => queue.name);
  const inherit = (key: string) => inheritedValue(editor.project, editor.chain.value, key);
  return (
    <>
      <Section title="Depends on" path="depends_process">
        {node.kind === 'process' ? (
          <DependsOn node={node} nodes={editor.graph.nodes} onEditJson={onEditJson} />
        ) : (
          <Muted>
            A for_each waits for its from process ({node.forEach.from ?? '?'}): it cannot declare depends_process.
          </Muted>
        )}
      </Section>
      <Section title="Conditions" path="when">
        <ConditionField
          name="when"
          label="Run only when"
          help="Examined once its dependencies allow it to run; not met: the process is ignored (on_ignore)."
          onEditJson={onEditJson}
        />
        {node.kind === 'process' && (
          <ConditionField
            name="expect"
            label="Expect"
            help="Examined when the executor ends well; not met: the process fails (not retried)."
            onEditJson={onEditJson}
          />
        )}
      </Section>
      <FlowFields inherit={inherit} queues={queues} />
    </>
  );
}
