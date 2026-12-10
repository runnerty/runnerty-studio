import { useId, useMemo, useRef, useState } from 'react';
import { isObject, parsePathString, type JsonPath } from '../../../../shared/jsonedit.ts';
import type { StartNode } from '../../../../shared/model/index.ts';
import { PenLine } from 'lucide-react';
import { Badge, Button, SegmentedControl, Tabs, TabsContent, TabsList, TabsTrigger } from '../../../ui/index.ts';
import { openRenameChain } from '../../chain-actions/actions.tsx';
import type { ChainEditor } from '../../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../../chain-editor/selection.ts';
import { ExprScopeProvider, buildScope, useEnvNames } from '../../expr/index.ts';
import {
  DiagnosticNote,
  FieldFrame,
  FormEnvProvider,
  JsonWidget,
  KeyValueWidget,
  NumberWidget,
  OtherProperties,
  PlainInput,
  SchemaForm,
  Suggestions,
  TextWidget,
  useFormEnv,
  type Schema
} from '../../forms/index.ts';
import { useInspectorFormEnv } from '../env.tsx';
import { JsonTab } from '../JsonTab.tsx';
import {
  ElementProvider,
  inheritedNotifications,
  inheritedValue,
  makeSetter,
  useElement,
  useElementDiagnostics
} from '../model.ts';
import { CHAIN_EVENTS, NotificationsEditor, PROCESS_EVENTS } from '../NotificationsEditor.tsx';
import { LinkButton, Muted, ReadOnlyNote, Section } from '../parts.tsx';
import { FlowFields } from '../process/FlowTab.tsx';
import { chainTabFor, useFocusField } from '../useFocusField.ts';
import { StartsTab } from './StartsTab.tsx';

/** `meta` of a chain, as the engine's chain schema describes it. */
const META_SCHEMA: Schema = {
  type: 'object',
  properties: {
    author: { type: 'string' },
    team: { type: 'string' },
    criticality: { type: 'string', enum: ['low', 'medium', 'high'] },
    contacts: { type: 'array', items: { type: 'object' } },
    fail_comments: { type: 'string' },
    extra_id: { type: 'string' },
    relaunchable: { type: 'boolean' },
    input_keys: { type: 'array', items: { type: 'string' } },
    keywords: { type: 'array', items: { type: 'string' } },
    max_expected_time: { type: 'string' }
  }
};

const DEFAULT_KEYS = [
  'retries',
  'retry_delay',
  'timeout',
  'chain_action_on_fail',
  'ignore_in_final_chain_status',
  'notificate_only_last_fail'
] as const;

/** The chain itself (selection `chain` or the Start node). */
export function ChainInspector({
  editor,
  node,
  focusPath,
  focusTick
}: {
  editor: ChainEditor;
  node: StartNode;
  focusPath: JsonPath | null;
  focusTick: number;
}) {
  const value = editor.chain.value ?? {};
  const diagnostics = useElementDiagnostics(editor, node);
  const envNames = useEnvNames();
  const scope = useMemo(
    () => buildScope(editor.project, editor.graph, null, envNames, editor.doc.text),
    [editor.project, editor.graph, envNames, editor.doc.text]
  );
  const element = { editor, base: [], value, set: makeSetter(editor, []) };
  const formEnv = useInspectorFormEnv(editor, node, diagnostics);
  const [tab, setTab] = useState(() => chainTabFor(focusPath) ?? 'general');
  const [lastTick, setLastTick] = useState(focusTick);
  const [jsonFocus, setJsonFocus] = useState<{ path: JsonPath; tick: number } | null>(null);
  if (focusTick !== lastTick) {
    setLastTick(focusTick);
    const wanted = chainTabFor(focusPath);
    if (wanted) setTab(wanted);
    if (wanted === 'json' && focusPath) setJsonFocus({ path: focusPath, tick: focusTick });
  }
  const root = useRef<HTMLDivElement>(null);
  useFocusField(root, focusPath, focusTick, tab);
  const errors = diagnostics.filter(d => d.level === 'error').length;
  const disabledReason = editor.writable ? undefined : (editor.file.readOnlyReason ?? 'This file is read only.');

  return (
    <ElementProvider value={element}>
      <FormEnvProvider value={formEnv}>
        <ExprScopeProvider scope={scope}>
          <div ref={root} className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 flex-col gap-1 px-3.5 pt-3.5 pb-2.5">
              <div className="flex items-center gap-2">
                <h2 className="min-w-0 truncate font-mono text-[13px] font-semibold text-fg">{editor.chain.id}</h2>
                <Badge tone="outline">chain</Badge>
                {errors > 0 && <Badge tone="error">{errors}</Badge>}
              </div>
              <p className="truncate text-2xs text-fg-3">
                {node.rows.map(row => row.text).join(' · ')} · <span className="font-mono">{editor.file.id}</span>
              </p>
            </div>
            {disabledReason && <ReadOnlyNote reason={disabledReason} />}
            <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
              <TabsList
                variant="line"
                className="sticky top-0 z-10 shrink-0 gap-3 bg-card px-3.5"
                aria-label="Sections"
              >
                <TabsTrigger value="general">General</TabsTrigger>
                <TabsTrigger value="starts">Starts</TabsTrigger>
                <TabsTrigger value="defaults">Defaults</TabsTrigger>
                <TabsTrigger value="notify">Notify</TabsTrigger>
                <TabsTrigger value="more">More</TabsTrigger>
                <TabsTrigger value="json">JSON</TabsTrigger>
              </TabsList>
              <div className="min-h-0 flex-1 overflow-y-auto" data-inspector-scroll>
                <TabsContent value="general">
                  {diagnostics.length > 0 && (
                    <Section title="Problems">
                      {diagnostics.map(d => (
                        <DiagnosticNote
                          key={`${d.path}:${d.code}:${d.message}`}
                          diagnostic={d}
                          action={
                            d.path && editor.chain.id ? (
                              <LinkButton
                                onClick={() =>
                                  useEditorSelection
                                    .getState()
                                    .select(editor.chain.id as string, { kind: 'chain' }, parsePathString(d.path))
                                }
                              >
                                Show {d.path}
                              </LinkButton>
                            ) : undefined
                          }
                        />
                      ))}
                    </Section>
                  )}
                  <GeneralSection />
                  <CustomValues />
                </TabsContent>
                <TabsContent value="starts">
                  <StartsTab />
                </TabsContent>
                <TabsContent value="defaults">
                  <DefaultsTab />
                </TabsContent>
                <TabsContent value="notify">
                  <NotificationsEditor
                    path={['notifications']}
                    events={CHAIN_EVENTS}
                    inherited={inheritedNotifications(editor.project, editor.chain.value, 'chain')}
                  />
                </TabsContent>
                <TabsContent value="more">
                  <MoreTab otherKeys={node.header.otherKeys} />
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

function GeneralSection() {
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const queues = useId();
  const text = (key: string) => (typeof value[key] === 'string' ? (value[key] as string) : undefined);
  return (
    <Section title="Chain">
      <FieldFrame
        label="Id"
        path={['id']}
        help="Other chains and tests name it: Rename changes it everywhere, with a preview first."
      >
        {() => (
          <div className="flex min-w-0 items-center gap-1.5">
            <code className="min-w-0 flex-1 truncate rounded-control border border-dashed border-line px-2.5 py-1.5 font-mono text-xs text-fg-2">
              {editor.chain.id}
            </code>
            <Button
              size="sm"
              icon={<PenLine />}
              disabled={disabled || !editor.chain.id}
              onClick={() => {
                const chainId = editor.chain.id;
                if (!chainId) return;
                void openRenameChain(chainId).then(next => {
                  if (next) useEditorSelection.getState().select(next, { kind: 'chain' });
                });
              }}
            >
              Rename…
            </Button>
          </div>
        )}
      </FieldFrame>
      <FieldFrame label="Name" path={['name']}>
        {ids => (
          <TextWidget
            label="Name"
            labelledBy={ids.labelId}
            value={text('name')}
            placeholder={editor.chain.id ?? ''}
            onChange={next => set(['name'], next)}
            removeWhenEmpty
          />
        )}
      </FieldFrame>
      <div className="grid grid-cols-2 gap-3">
        <FieldFrame label="Namespace" path={['namespace']} help="For runnerty -n.">
          {ids => (
            <PlainInput
              id={ids.id}
              describedBy={ids.describedBy}
              value={text('namespace')}
              placeholder="none"
              onChange={next => set(['namespace'], next)}
            />
          )}
        </FieldFrame>
        <FieldFrame label="Exec id" path={['execId']} help="Own id per execution.">
          {ids => (
            <TextWidget
              label="Exec id"
              labelledBy={ids.labelId}
              value={text('execId')}
              placeholder="@GETDATE(…)"
              onChange={next => set(['execId'], next)}
              removeWhenEmpty
            />
          )}
        </FieldFrame>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_92px] gap-3">
        <FieldFrame label="Queue" path={['queue']}>
          {ids => (
            <>
              <PlainInput
                id={ids.id}
                value={text('queue')}
                placeholder="none"
                list={queues}
                onChange={next => set(['queue'], next)}
              />
              <Suggestions id={queues} values={editor.project.config.queues.map(queue => queue.name)} />
            </>
          )}
        </FieldFrame>
        <FieldFrame label="Priority" path={['priority']}>
          {ids => (
            <NumberWidget
              id={ids.id}
              label="Priority"
              value={value.priority}
              placeholder="0"
              fx={false}
              onChange={next => set(['priority'], next)}
            />
          )}
        </FieldFrame>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FieldFrame label="Chain retries" path={['retries']} help='Only with chain_action_on_fail "retry".'>
          {ids => (
            <NumberWidget
              id={ids.id}
              label="Chain retries"
              value={value.retries}
              integer
              placeholder="0"
              fx={false}
              onChange={next => set(['retries'], next)}
            />
          )}
        </FieldFrame>
        <FieldFrame label="Retry delay" path={['retry_delay']}>
          {ids =>
            typeof value.retry_delay === 'number' ? (
              <NumberWidget
                id={ids.id}
                label="Retry delay"
                value={value.retry_delay}
                fx={false}
                onChange={next => set(['retry_delay'], next)}
              />
            ) : (
              <PlainInput
                id={ids.id}
                value={text('retry_delay')}
                placeholder="1m"
                onChange={next => set(['retry_delay'], next)}
              />
            )
          }
        </FieldFrame>
      </div>
      <FieldFrame
        label="If asked while running"
        path={['ignore_on_concurrence']}
        help={
          value.ignore_on_concurrence === false
            ? 'The new execution waits and runs afterwards, in order.'
            : 'The new execution is discarded (the default).'
        }
      >
        {() => (
          <SegmentedControl
            label="If asked while running"
            size="sm"
            fill
            value={
              value.ignore_on_concurrence === false
                ? 'wait'
                : value.ignore_on_concurrence === true
                  ? 'discard'
                  : 'default'
            }
            onValueChange={next => set(['ignore_on_concurrence'], next === 'default' ? undefined : next === 'discard')}
            options={[
              { value: 'default', label: 'Default', disabled },
              { value: 'discard', label: 'Discard', disabled },
              { value: 'wait', label: 'Wait', disabled }
            ]}
          />
        )}
      </FieldFrame>
      <FieldFrame
        label="Disabled"
        path={['disable']}
        help="A disabled chain is not loaded (a warning at start)."
        inline
      >
        {() => (
          <SegmentedControl
            label="Disabled"
            size="sm"
            value={value.disable === true ? 'yes' : value.disable === false ? 'no' : 'default'}
            onValueChange={next => set(['disable'], next === 'default' ? undefined : next === 'yes')}
            options={[
              { value: 'default', label: 'Default', disabled },
              { value: 'yes', label: 'Yes', disabled },
              { value: 'no', label: 'No', disabled }
            ]}
          />
        )}
      </FieldFrame>
    </Section>
  );
}

function CustomValues() {
  const { value, set } = useElement();
  const custom = value.custom_values;
  return (
    <Section
      title="Custom values"
      path="custom_values"
      description="Read with @GV(NAME); they may be expressions and override global values of the same name."
    >
      <FieldFrame label="Custom values" path={['custom_values']} deep labelHidden>
        {() =>
          custom === undefined || isObject(custom) ? (
            <KeyValueWidget
              value={custom as Record<string, unknown> | undefined}
              onSet={(key, next) => set(['custom_values', key], next)}
              onReplace={next => set(['custom_values'], next, 'Edit custom_values')}
              keyLabel="Name"
              valueLabel="Value"
              addLabel="Add value"
              newKey="NAME"
              empty="No custom values."
            />
          ) : (
            <JsonWidget value={custom} label="Custom values" onChange={next => set(['custom_values'], next)} />
          )
        }
      </FieldFrame>
    </Section>
  );
}

/** `defaults_processes`: the same Flow fields and notifications, inherited by every process that lacks them. */
function DefaultsTab() {
  const { editor, value } = useElement();
  const env = useFormEnv();
  const defaults = value.defaults_processes;
  const prefix = 'defaults_processes.';
  const defaultsEnv = {
    ...env,
    diagnostics: env.diagnostics
      .filter(d => d.path.startsWith(prefix))
      .map(d => ({ ...d, path: d.path.slice(prefix.length) }))
  };
  const object = isObject(defaults) ? defaults : {};
  const element = {
    editor,
    base: ['defaults_processes'],
    value: object,
    set: makeSetter(editor, ['defaults_processes'])
  };
  const queues = editor.project.config.queues.map(queue => queue.name);
  const others = Object.keys(object).filter(key => !([...DEFAULT_KEYS, 'notifications'] as string[]).includes(key));
  if (defaults !== undefined && !isObject(defaults)) {
    return (
      <Section title="Defaults for processes">
        <JsonWidget
          value={defaults}
          label="defaults_processes"
          onChange={next => makeSetter(editor, [])(['defaults_processes'], next)}
        />
      </Section>
    );
  }
  return (
    <ElementProvider value={element}>
      <FormEnvProvider value={defaultsEnv}>
        <div className="px-3.5 pt-3">
          <Muted>
            Every process of the chain that does not declare one of these inherits it. Above them: defaults.process of
            the config.
          </Muted>
        </div>
        <FlowFields
          keys={DEFAULT_KEYS}
          inherit={key => inheritedValue(editor.project, editor.chain.value, key, true)}
          queues={queues}
          defaults
        />
        <NotificationsEditor
          path={['notifications']}
          events={PROCESS_EVENTS}
          inherited={inheritedNotifications(editor.project, editor.chain.value, 'defaults')}
          title="Notifications of every process"
        />
        {others.length > 0 && (
          <Section title="Other defaults">
            <OtherProperties
              value={object}
              keys={others}
              path={[]}
              onSet={element.set}
              label="Other defaults (JSON): output…"
            />
          </Section>
        )}
      </FormEnvProvider>
    </ElementProvider>
  );
}

function MoreTab({ otherKeys }: { otherKeys: string[] }) {
  const { value, set } = useElement();
  const meta = value.meta;
  const legacy = ['iterable', 'input', 'max_parallel', 'abort_iteration_serie_on_error'].filter(
    key => value[key] !== undefined
  );
  return (
    <>
      <Section
        title="Meta"
        path="meta"
        description="Information for people and tools: author, team, criticality, contacts…"
      >
        {meta === undefined || isObject(meta) ? (
          <SchemaForm
            schema={META_SCHEMA}
            hints={{
              order: ['author', 'team', 'criticality', 'contacts', 'fail_comments', 'max_expected_time', 'keywords'],
              fields: {
                criticality: { label: 'Criticality' },
                contacts: { label: 'Contacts', widget: 'json', help: '[{ "name", "email", "phone" }]' },
                fail_comments: { label: 'What to do when it fails', widget: 'multiline', rows: 2 },
                extra_id: { group: 'advanced' },
                relaunchable: { group: 'advanced' },
                input_keys: { group: 'advanced' },
                keywords: { group: 'advanced' },
                max_expected_time: { label: 'Max expected time', placeholder: '30m' }
              }
            }}
            value={isObject(meta) ? meta : {}}
            path={['meta']}
            onSet={set}
          />
        ) : (
          <JsonWidget value={meta} label="Meta" onChange={next => set(['meta'], next)} />
        )}
      </Section>
      {legacy.length > 0 && (
        <Section
          title="Iterable chain (legacy)"
          description="A chain that runs once per row of a process of another chain. Prefer for_each."
        >
          <OtherProperties
            value={value}
            keys={legacy}
            path={[]}
            onSet={set}
            label="iterable, input, max_parallel (JSON)"
          />
        </Section>
      )}
      <Section
        title="Other properties"
        description="runnerty.io and keys without a form of their own, kept as written."
      >
        {otherKeys.length === 0 ? (
          <Muted>None.</Muted>
        ) : (
          <OtherProperties value={value} keys={otherKeys} path={[]} onSet={set} />
        )}
      </Section>
    </>
  );
}
