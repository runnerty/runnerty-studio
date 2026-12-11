import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Braces, Plus, X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../../shared/jsonedit.ts';
import {
  normalizeDependency,
  simpleTerms,
  type ConditionContext,
  type DependencyStatus,
  type GraphNode,
  type ProcessNode,
  type SimpleTerm
} from '../../../../shared/model/index.ts';
import { getT, modelField, useT } from '../../../i18n/index.ts';
import { IconButton, SegmentedControl, Select } from '../../../ui/index.ts';
import {
  FieldFrame,
  JsonWidget,
  Note,
  NumberWidget,
  PlainInput,
  ResetButton,
  Suggestions,
  TextWidget,
  useFormEnv
} from '../../forms/index.ts';
import { ConditionBuilder, ProcessSelect, StatusSelect, statusHelp } from '../conditions/ConditionBuilder.tsx';
import { type Inherited, inheritedFrom, shortValue, useElement } from '../model.ts';
import { LinkButton, Muted, Section } from '../parts.tsx';

// ───────────────────────────── Inheritable fields ─────────────────────────────

/** "inherited: 1 (chain defaults)" and the Override / Reset actions of a field that defaults can give. */
function inheritActions(
  own: unknown,
  inherited: Inherited | undefined,
  onOverride: () => void,
  onReset: () => void,
  disabled: boolean
): ReactNode {
  const t = getT('inspector');
  if (own === undefined && inherited)
    return (
      <LinkButton onClick={onOverride} disabled={disabled} title={t('inherit.overrideHint')}>
        {t('inherit.override')}
      </LinkButton>
    );
  if (own !== undefined)
    return (
      <ResetButton
        label={inherited ? t('inherit.reset') : getT('common')('action.remove')}
        onClick={onReset}
        disabled={disabled}
      />
    );
  return null;
}

function inheritedHelp(inherited: Inherited | undefined, own: unknown): ReactNode {
  if (!inherited) return undefined;
  const t = getT('inspector');
  const params = { from: inheritedFrom(inherited.from), value: shortValue(inherited.value) };
  return own === undefined ? t('inherit.help', params) : t('inherit.overrides', params);
}

/** "From chain defaults": the help of a field that shows an inherited value. */
function fromHelp(field: { own: unknown; inherited: Inherited | undefined }): string | undefined {
  return field.inherited && field.own === undefined
    ? getT('inspector')('inherit.short', { from: inheritedFrom(field.inherited.from) })
    : undefined;
}

const ACTION_HELP = {
  abort: 'onFail.abort',
  continue: 'onFail.continue',
  retry: 'onFail.retry'
} as const;

export interface FlowFieldsProps {
  /** Which fields to show (all by default). */
  keys?: readonly string[];
  inherit: (key: string) => Inherited | undefined;
  queues: string[];
  /** The element is a chain's defaults_processes (no queue, priority, fail_on_child_fail). */
  defaults?: boolean;
}

/** retries, retry_delay, timeout, queue, priority, chain_action_on_fail and the three flags. */
export function FlowFields({ keys, inherit, queues, defaults }: FlowFieldsProps) {
  const t = useT('inspector');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const listId = useId();
  const show = (key: string) => !keys || keys.includes(key);
  const field = (key: string) => ({ own: value[key], inherited: inherit(key) });

  const retries = field('retries');
  const delay = field('retry_delay');
  const timeout = field('timeout');
  const action = field('chain_action_on_fail');
  const ownTimeout = isObject(timeout.own) ? timeout.own : undefined;
  const inheritedTimeout = timeout.inherited && isObject(timeout.inherited.value) ? timeout.inherited.value : undefined;
  const actionValue = typeof action.own === 'string' ? action.own : undefined;
  const effectiveAction =
    actionValue ?? (typeof action.inherited?.value === 'string' ? action.inherited.value : undefined) ?? 'abort';

  return (
    <>
      <Section title={t('retries.title')} path="retries">
        <div className="grid grid-cols-2 gap-3">
          {show('retries') && (
            <FieldFrame
              label={t('retries.label')}
              path={['retries']}
              help={fromHelp(retries)}
              actions={inheritActions(
                retries.own,
                retries.inherited,
                () => set(['retries'], retries.inherited?.value),
                () => set(['retries'], undefined),
                disabled
              )}
            >
              {ids => (
                <NumberWidget
                  id={ids.id}
                  describedBy={ids.describedBy}
                  invalid={ids.invalid}
                  label={t('retries.label')}
                  value={retries.own}
                  integer
                  placeholder={
                    retries.inherited ? t('inherit.placeholder', { value: shortValue(retries.inherited.value) }) : '0'
                  }
                  fx={false}
                  onChange={next => set(['retries'], next)}
                />
              )}
            </FieldFrame>
          )}
          {show('retry_delay') && (
            <FieldFrame
              label={t('field.retryDelay')}
              path={['retry_delay']}
              help={fromHelp(delay)}
              actions={inheritActions(
                delay.own,
                delay.inherited,
                () => set(['retry_delay'], delay.inherited?.value),
                () => set(['retry_delay'], undefined),
                disabled
              )}
            >
              {ids =>
                typeof delay.own === 'number' ? (
                  <NumberWidget
                    id={ids.id}
                    label={t('retryDelay.ms')}
                    value={delay.own}
                    fx={false}
                    onChange={next => set(['retry_delay'], next)}
                  />
                ) : (
                  <PlainInput
                    id={ids.id}
                    describedBy={ids.describedBy}
                    value={delay.own as string | undefined}
                    placeholder={
                      delay.inherited
                        ? t('inherit.placeholder', { value: shortValue(delay.inherited.value) })
                        : t('placeholder.noDelay')
                    }
                    onChange={next => set(['retry_delay'], next)}
                  />
                )
              }
            </FieldFrame>
          )}
        </div>
        {show('timeout') && (
          <FieldFrame
            label={t('timeout.label')}
            path={['timeout']}
            deep
            help={inheritedHelp(timeout.inherited, timeout.own) ?? t('timeout.help')}
            actions={inheritActions(
              timeout.own,
              timeout.inherited,
              () => set(['timeout'], timeout.inherited?.value),
              () => set(['timeout'], undefined),
              disabled
            )}
          >
            {ids =>
              timeout.own !== undefined && !ownTimeout ? (
                <JsonWidget value={timeout.own} label={t('timeout.label')} onChange={next => set(['timeout'], next)} />
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
                  <PlainInput
                    id={ids.id}
                    label={t('timeout.delay')}
                    describedBy={ids.describedBy}
                    value={
                      ownTimeout ? (ownTimeout.delay === undefined ? undefined : String(ownTimeout.delay)) : undefined
                    }
                    placeholder={
                      inheritedTimeout
                        ? t('inherit.timeoutPlaceholder', {
                            delay: String(inheritedTimeout.delay),
                            action: String(inheritedTimeout.action ?? 'end')
                          })
                        : t('placeholder.noTimeout')
                    }
                    onChange={next => {
                      if (next === undefined) set(['timeout'], undefined);
                      else set(['timeout', 'delay'], /^\d+$/.test(next) ? Number(next) : next);
                    }}
                  />
                  <SegmentedControl
                    label={t('timeout.action')}
                    size="sm"
                    value={ownTimeout ? String(ownTimeout.action ?? 'end') : ''}
                    onValueChange={next => {
                      if (!ownTimeout) set(['timeout'], { ...(inheritedTimeout ?? { delay: '10m' }), action: next });
                      else set(['timeout', 'action'], next);
                    }}
                    options={[
                      { value: 'end', label: 'end', disabled },
                      { value: 'error', label: 'error', disabled }
                    ]}
                  />
                </div>
              )
            }
          </FieldFrame>
        )}
      </Section>

      {show('chain_action_on_fail') && (
        <Section title={t('onFail.title')} path="chain_action_on_fail">
          <FieldFrame
            label={t('onFail.label')}
            path={['chain_action_on_fail']}
            deep
            help={fromHelp(action)}
            actions={inheritActions(
              action.own,
              action.inherited,
              () => set(['chain_action_on_fail'], action.inherited?.value),
              () => set(['chain_action_on_fail'], undefined),
              disabled
            )}
          >
            {() =>
              action.own !== undefined && typeof action.own !== 'string' ? (
                <div className="flex flex-col gap-1.5">
                  <Note tone="warning">{t('onFail.legacyForm')}</Note>
                  <JsonWidget
                    value={action.own}
                    label={t('onFail.label')}
                    onChange={next => set(['chain_action_on_fail'], next)}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <SegmentedControl
                    label={t('onFail.label')}
                    size="sm"
                    fill
                    value={actionValue ?? ''}
                    onValueChange={next => set(['chain_action_on_fail'], next)}
                    options={['abort', 'continue', 'retry'].map(item => ({ value: item, label: item, disabled }))}
                  />
                  <Muted>
                    {actionValue === undefined && (
                      <span className="text-fg-3">
                        {action.inherited ? t('onFail.inherited') : getT('common')('word.byDefault')} ·{' '}
                      </span>
                    )}
                    {Object.hasOwn(ACTION_HELP, effectiveAction)
                      ? t(ACTION_HELP[effectiveAction as keyof typeof ACTION_HELP])
                      : t('onFail.legacyValue', { value: effectiveAction })}
                  </Muted>
                </div>
              )
            }
          </FieldFrame>
          {show('ignore_in_final_chain_status') && (
            <TriState
              name="ignore_in_final_chain_status"
              label={t('ignoreInFinal.label')}
              help={t('ignoreInFinal.help')}
              inherited={inherit('ignore_in_final_chain_status')}
            />
          )}
          {show('notificate_only_last_fail') && (
            <TriState
              name="notificate_only_last_fail"
              label={t('onlyLastFail.label')}
              help={t('onlyLastFail.help')}
              inherited={inherit('notificate_only_last_fail')}
            />
          )}
          {show('fail_on_child_fail') && !defaults && (
            <TriState
              name="fail_on_child_fail"
              label={t('failOnChild.label')}
              help={t('failOnChild.help')}
              inherited={undefined}
            />
          )}
        </Section>
      )}

      {(show('queue') || show('priority')) && !defaults && (
        <Section title={t('field.queue')} path="queue">
          <div className="grid grid-cols-[minmax(0,1fr)_92px] gap-3">
            <FieldFrame
              label={t('field.queue')}
              path={['queue']}
              actions={
                value.queue !== undefined ? (
                  <ResetButton
                    label={t('queue.remove')}
                    onClick={() => set(['queue'], undefined)}
                    disabled={disabled}
                  />
                ) : undefined
              }
            >
              {ids => (
                <>
                  <PlainInput
                    id={ids.id}
                    describedBy={ids.describedBy}
                    value={typeof value.queue === 'string' ? value.queue : undefined}
                    placeholder={t('placeholder.noQueue')}
                    list={listId}
                    onChange={next => set(['queue'], next)}
                  />
                  <Suggestions id={listId} values={queues} />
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
          <Muted>{t('queue.help')}</Muted>
        </Section>
      )}
    </>
  );
}

/** A flag with three states: not set (default or inherited), yes, no. */
function TriState({
  name,
  label,
  help,
  inherited
}: {
  name: string;
  label: string;
  help: string;
  inherited: Inherited | undefined;
}) {
  const t = useT('inspector');
  const common = useT('common');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const own = value[name];
  const current = own === true ? 'yes' : own === false ? 'no' : '';
  const inheritedText = inherited
    ? t(inherited.value === true ? 'tri.inheritedYes' : 'tri.inheritedNo')
    : getT('common')('word.byDefault');
  return (
    <FieldFrame label={label} path={[name]} help={help} inline>
      {() =>
        own !== undefined && typeof own !== 'boolean' ? (
          <TextWidget value={String(own)} onChange={next => set([name], next)} label={label} />
        ) : (
          <SegmentedControl
            label={label}
            size="sm"
            value={current || 'unset'}
            onValueChange={next => set([name], next === 'unset' ? undefined : next === 'yes')}
            options={[
              { value: 'unset', label: inheritedText, disabled },
              { value: 'yes', label: common('word.yes'), disabled },
              { value: 'no', label: common('word.no'), disabled }
            ]}
          />
        )
      }
    </FieldFrame>
  );
}

// ───────────────────────────── Depends on ─────────────────────────────

/** Processes a process can wait for: its scope (main chain, or the rows of its container), not itself. */
export function eligibleSources(nodes: GraphNode[], node: GraphNode): string[] {
  const scope = node.kind === 'process' ? (node.parent ?? null) : null;
  return nodes
    .filter(other => other.kind !== 'start' && other.key !== node.key)
    .filter(other => (other.kind === 'process' ? (other.parent ?? null) : null) === scope)
    .map(other => (other.kind === 'start' ? '' : other.id))
    .filter(id => id !== '');
}

export function DependsOn({
  node,
  nodes,
  onEditJson
}: {
  node: ProcessNode;
  nodes: GraphNode[];
  onEditJson: (path: JsonPath) => void;
}) {
  const t = useT('inspector');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const [builder, setBuilder] = useState(false);
  const own = value.depends_process;
  const processes = eligibleSources(nodes, node);
  const write = (next: unknown) => set(['depends_process'], next, t('undo.edit', { name: 'depends_process' }));

  if (node.placement.kind === 'sequence' && own === undefined) {
    return (
      <Muted>
        {node.step === 1
          ? t('depends.stepFirst', { step: 1 })
          : t('depends.stepNext', { step: node.step ?? '?', previous: (node.step ?? 2) - 1 })}
      </Muted>
    );
  }
  if (node.perRow && own === undefined) {
    return <Muted>{t('depends.perRow', { from: node.perRow.from ?? '?' })}</Muted>;
  }

  const terms = simpleTerms(own);
  const form = node.dependency?.form ?? 'simple';
  if (form === 'opaque') {
    return (
      <div className="flex flex-col gap-1.5">
        <Note tone="warning">
          {node.dependency?.tree.kind === 'opaque' ? modelField(node.dependency.tree, 'reason') : t('depends.opaque')}
        </Note>
        <code className="block rounded-small bg-tile px-2 py-1.5 font-mono text-[11px] break-all text-fg-2">
          {JSON.stringify(own)}
        </code>
        <LinkButton onClick={() => onEditJson(['depends_process'])}>
          <Braces />
          {t('editAsJson')}
        </LinkButton>
      </div>
    );
  }
  if (terms && !builder) {
    const setTerms = (next: SimpleTerm[]) => write(normalizeDependency(next));
    const unused = processes.filter(id => !terms.some(term => term.process === id));
    return (
      <div className="flex flex-col gap-1.5">
        {terms.length === 0 && <Muted>{t('depends.nothing')}</Muted>}
        {terms.map((term, index) => (
          <div key={`${term.process}:${index}`} className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1">
              <ProcessSelect
                label={t('depends.item', { number: index + 1 })}
                value={term.process}
                processes={[term.process, ...unused].filter(
                  (id, at, all) => all.indexOf(id) === at && processes.includes(id)
                )}
                onChange={process => setTerms(terms.map((other, at) => (at === index ? { ...other, process } : other)))}
              />
              <StatusSelect
                label={t('depends.statusOf', { process: term.process })}
                value={term.status}
                onChange={(status: DependencyStatus) =>
                  setTerms(terms.map((other, at) => (at === index ? { ...other, status } : other)))
                }
              />
              <IconButton
                size="sm"
                label={t('remove', { name: term.process })}
                icon={<X />}
                disabled={disabled}
                onClick={() => setTerms(terms.filter((_, at) => at !== index))}
                className="size-6 text-fg-3"
              />
            </div>
            {term.status !== 'end' && <p className="pl-1 text-2xs text-fg-3">{statusHelp(term.status)}</p>}
          </div>
        ))}
        <div className="flex items-center gap-1">
          {unused.length > 0 && (
            <Select
              key={terms.map(term => term.process).join(',')}
              size="sm"
              label={t('depends.add')}
              placeholder={t('depends.addPlaceholder')}
              value={undefined}
              disabled={disabled}
              icon={<Plus />}
              onValueChange={process => setTerms([...terms, { process, status: 'end' }])}
              options={unused.map(id => ({ value: id, label: <span className="font-mono">{id}</span> }))}
              className="min-w-0 flex-1"
            />
          )}
          <LinkButton onClick={() => setBuilder(true)} disabled={disabled} title={t('depends.conditionHint')}>
            {t('depends.condition')}
          </LinkButton>
        </div>
        {terms.length > 1 && <Muted>{t('depends.all')}</Muted>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {node.join && (
        <p className="rounded-small bg-tile px-2 py-1.5 text-2xs text-fg-2">
          <span className="text-fg-3">{t('depends.runsWhen')} </span>
          <span className="font-mono">{modelField(node.join, 'text')}</span>
        </p>
      )}
      <ConditionBuilder
        value={own ?? []}
        context="depends_process"
        processes={processes}
        label={t('flow.dependsOn')}
        onChange={next => write(next === undefined || (Array.isArray(next) && next.length === 0) ? undefined : next)}
        onEditJson={() => onEditJson(['depends_process'])}
      />
      {terms && <LinkButton onClick={() => setBuilder(false)}>{t('depends.backToList')}</LinkButton>}
    </div>
  );
}

// ───────────────────────────── when / expect / output_filter ─────────────────────────────

const isDraft = (value: unknown): boolean =>
  isObject(value) && Object.keys(value)[0] === '' && Object.keys(value).length === 1;

/** A condition over values; a new one is kept here until its expression is written. */
export function ConditionField({
  name,
  label,
  help,
  context = 'values',
  onEditJson
}: {
  name: string;
  label: string;
  help: ReactNode;
  context?: ConditionContext;
  onEditJson: (path: JsonPath) => void;
}) {
  const t = useT('inspector');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const [draft, setDraft] = useState<unknown>(undefined);
  const own = value[name];
  const shown = own ?? draft;
  return (
    <FieldFrame label={label} path={[name]} deep help={help}>
      {() =>
        shown === undefined ? (
          <div className="flex">
            <LinkButton disabled={disabled} onClick={() => setDraft({ '': { $eq: '' } })}>
              <Plus />
              {t('condition.add')}
            </LinkButton>
          </div>
        ) : (
          <ConditionBuilder
            value={shown}
            context={context}
            processes={[]}
            label={label}
            onEditJson={() => onEditJson([name])}
            onChange={next => {
              if (own === undefined && (next === undefined || isDraft(next))) setDraft(next);
              else {
                setDraft(undefined);
                set([name], next, t('undo.edit', { name }));
              }
            }}
          />
        )
      }
    </FieldFrame>
  );
}
