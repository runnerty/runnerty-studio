import { useId, useMemo, useRef, useState } from 'react';
import { isObject, parsePathString, type JsonPath } from '../../../../shared/jsonedit.ts';
import type { StartNode } from '../../../../shared/model/index.ts';
import { PenLine } from 'lucide-react';
import { getT, useT } from '../../../i18n/index.ts';
import {
  Badge,
  IconButton,
  InfoTip,
  SegmentedControl,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '../../../ui/index.ts';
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
import { LinkButton, ReadOnlyNote, Section } from '../parts.tsx';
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
  const t = useT('inspector');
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
  const disabledReason = editor.writable ? undefined : (editor.file.readOnlyReason ?? t('readOnly'));

  return (
    <ElementProvider value={element}>
      <FormEnvProvider value={formEnv}>
        <ExprScopeProvider scope={scope}>
          <div ref={root} className="flex min-h-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-1 px-3.5 pt-3.5 pb-2.5">
              <h2 className="min-w-0 truncate font-mono text-[13px] font-semibold text-fg">{editor.chain.id}</h2>
              <IconButton
                size="sm"
                label={t('chain.rename')}
                icon={<PenLine />}
                disabled={!editor.writable || !editor.chain.id}
                onClick={() => {
                  const chainId = editor.chain.id;
                  if (!chainId) return;
                  void openRenameChain(chainId).then(next => {
                    if (next) useEditorSelection.getState().select(next, { kind: 'chain' });
                  });
                }}
                className="size-6"
              />
              <span className="text-2xs text-fg-3">{t('chain.badge')}</span>
              {errors > 0 && (
                <Badge tone="error" className="ml-auto">
                  {getT('common')('count.errors', { count: errors })}
                </Badge>
              )}
            </div>
            {disabledReason && <ReadOnlyNote reason={disabledReason} />}
            <Tabs value={tab} onValueChange={setTab} className="flex min-h-0 flex-1 flex-col">
              <TabsList
                variant="line"
                className="sticky top-0 z-10 shrink-0 gap-3 bg-card px-3.5 [&:lang(es)]:gap-2.5"
                aria-label={t('tabs.label')}
              >
                <TabsTrigger value="general">{t('tab.general')}</TabsTrigger>
                <TabsTrigger value="starts">{t('tab.starts')}</TabsTrigger>
                <TabsTrigger value="defaults">{t('tab.defaults')}</TabsTrigger>
                <TabsTrigger value="notify">{t('tab.notify')}</TabsTrigger>
                <TabsTrigger value="more">{t('tab.more')}</TabsTrigger>
                <TabsTrigger value="json">{t('tab.json')}</TabsTrigger>
              </TabsList>
              <div className="min-h-0 flex-1 overflow-y-auto" data-inspector-scroll>
                <TabsContent value="general">
                  {diagnostics.length > 0 && (
                    <Section title={t('problems.title')}>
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
                                {t('problems.show', { path: d.path })}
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
  const t = useT('inspector');
  const common = useT('common');
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const queues = useId();
  const text = (key: string) => (typeof value[key] === 'string' ? (value[key] as string) : undefined);
  return (
    <Section title={t('chain.title')}>
      <FieldFrame label={t('field.name')} path={['name']}>
        {ids => (
          <TextWidget
            label={t('field.name')}
            labelledBy={ids.labelId}
            value={text('name')}
            placeholder={editor.chain.id ?? ''}
            onChange={next => set(['name'], next)}
            removeWhenEmpty
          />
        )}
      </FieldFrame>
      <div className="grid grid-cols-2 gap-3">
        <FieldFrame label={t('chain.namespace')} path={['namespace']} help={t('chain.namespaceHelp')}>
          {ids => (
            <PlainInput
              id={ids.id}
              describedBy={ids.describedBy}
              value={text('namespace')}
              placeholder={t('placeholder.noNamespace')}
              onChange={next => set(['namespace'], next)}
            />
          )}
        </FieldFrame>
        <FieldFrame label={t('chain.execId')} path={['execId']}>
          {ids => (
            <TextWidget
              label={t('chain.execId')}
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
        <FieldFrame label={t('field.queue')} path={['queue']}>
          {ids => (
            <>
              <PlainInput
                id={ids.id}
                value={text('queue')}
                placeholder={t('placeholder.noQueue')}
                list={queues}
                onChange={next => set(['queue'], next)}
              />
              <Suggestions id={queues} values={editor.project.config.queues.map(queue => queue.name)} />
            </>
          )}
        </FieldFrame>
        <FieldFrame label={t('field.priority')} path={['priority']}>
          {ids => (
            <NumberWidget
              id={ids.id}
              label={t('field.priority')}
              value={value.priority}
              placeholder="0"
              fx={false}
              onChange={next => set(['priority'], next)}
            />
          )}
        </FieldFrame>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <FieldFrame label={t('chain.retries')} path={['retries']} help={t('chain.retriesHelp')}>
          {ids => (
            <NumberWidget
              id={ids.id}
              label={t('chain.retries')}
              value={value.retries}
              integer
              placeholder="0"
              fx={false}
              onChange={next => set(['retries'], next)}
            />
          )}
        </FieldFrame>
        <FieldFrame label={t('field.retryDelay')} path={['retry_delay']}>
          {ids =>
            typeof value.retry_delay === 'number' ? (
              <NumberWidget
                id={ids.id}
                label={t('field.retryDelay')}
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
        label={t('chain.concurrence')}
        path={['ignore_on_concurrence']}
        help={
          <>
            <span className="block">{t('chain.concurrence.discard')}</span>
            <span className="mt-1 block">{t('chain.concurrence.wait')}</span>
          </>
        }
      >
        {() => (
          <SegmentedControl
            label={t('chain.concurrence')}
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
              { value: 'default', label: getT('common')('word.byDefault'), disabled },
              { value: 'discard', label: t('chain.concurrence.discardOption'), disabled },
              { value: 'wait', label: t('chain.concurrence.waitOption'), disabled }
            ]}
          />
        )}
      </FieldFrame>
      <FieldFrame label={t('chain.disabled')} path={['disable']} help={t('chain.disabledHelp')} inline>
        {() => (
          <SegmentedControl
            label={t('chain.disabled')}
            size="sm"
            value={value.disable === true ? 'yes' : value.disable === false ? 'no' : 'default'}
            onValueChange={next => set(['disable'], next === 'default' ? undefined : next === 'yes')}
            options={[
              { value: 'default', label: getT('common')('word.byDefault'), disabled },
              { value: 'yes', label: common('word.yes'), disabled },
              { value: 'no', label: common('word.no'), disabled }
            ]}
          />
        )}
      </FieldFrame>
      <div className="flex min-w-0 items-baseline gap-2 text-2xs">
        <span className="shrink-0 text-fg-3">{t('chain.file')}</span>
        <code className="min-w-0 truncate font-mono text-fg-2" title={editor.file.id}>
          {editor.file.id}
        </code>
      </div>
    </Section>
  );
}

function CustomValues() {
  const t = useT('inspector');
  const { value, set } = useElement();
  const custom = value.custom_values;
  return (
    <Section title={t('custom.title')} path="custom_values" description={t('custom.description')}>
      <FieldFrame label={t('custom.title')} path={['custom_values']} deep labelHidden>
        {() =>
          custom === undefined || isObject(custom) ? (
            <KeyValueWidget
              value={custom as Record<string, unknown> | undefined}
              onSet={(key, next) => set(['custom_values', key], next)}
              onReplace={next => set(['custom_values'], next, t('undo.edit', { name: 'custom_values' }))}
              keyLabel={t('field.name')}
              valueLabel={t('field.value')}
              addLabel={t('custom.add')}
              newKey="NAME"
            />
          ) : (
            <JsonWidget value={custom} label={t('custom.title')} onChange={next => set(['custom_values'], next)} />
          )
        }
      </FieldFrame>
    </Section>
  );
}

/** `defaults_processes`: the same Flow fields and notifications, inherited by every process that lacks them. */
function DefaultsTab() {
  const t = useT('inspector');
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
      <Section title={t('defaults.title')}>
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
        <div className="flex items-center gap-1.5 px-3.5 pt-3.5 text-2xs text-fg-3">
          {t('defaults.title')}
          <InfoTip label={t('defaults.title')}>{t('defaults.intro')}</InfoTip>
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
          title={t('defaults.notifications')}
        />
        {others.length > 0 && (
          <Section title={t('defaults.others')}>
            <OtherProperties
              value={object}
              keys={others}
              path={[]}
              onSet={element.set}
              label={t('defaults.othersLabel')}
            />
          </Section>
        )}
      </FormEnvProvider>
    </ElementProvider>
  );
}

function MoreTab({ otherKeys }: { otherKeys: string[] }) {
  const t = useT('inspector');
  const { value, set } = useElement();
  const meta = value.meta;
  const legacy = ['iterable', 'input', 'max_parallel', 'abort_iteration_serie_on_error'].filter(
    key => value[key] !== undefined
  );
  return (
    <>
      <Section title="Meta" path="meta" description={t('meta.description')}>
        {meta === undefined || isObject(meta) ? (
          <SchemaForm
            schema={META_SCHEMA}
            hints={{
              order: ['author', 'team', 'criticality', 'contacts', 'fail_comments', 'max_expected_time', 'keywords'],
              fields: {
                author: { label: t('meta.author') },
                team: { label: t('meta.team') },
                criticality: { label: t('meta.criticality') },
                contacts: { label: t('meta.contacts'), widget: 'json', help: '[{ "name", "email", "phone" }]' },
                fail_comments: { label: t('meta.failComments'), widget: 'multiline', rows: 2 },
                extra_id: { label: t('meta.extraId'), group: 'advanced' },
                relaunchable: { label: t('meta.relaunchable'), group: 'advanced' },
                input_keys: { label: t('meta.inputKeys'), group: 'advanced' },
                keywords: { label: t('meta.keywords'), group: 'advanced' },
                max_expected_time: { label: t('meta.maxExpectedTime'), placeholder: '30m' }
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
        <Section title={t('legacy.title')} description={t('legacy.description')}>
          <OtherProperties
            value={value}
            keys={legacy}
            path={[]}
            onSet={set}
            label="iterable, input, max_parallel (JSON)"
          />
        </Section>
      )}
      {otherKeys.length > 0 && (
        <Section title={t('otherProperties.title')} description={t('more.othersDescription')}>
          <OtherProperties value={value} keys={otherKeys} path={[]} onSet={set} />
        </Section>
      )}
    </>
  );
}
