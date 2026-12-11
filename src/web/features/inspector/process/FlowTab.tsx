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
import { ConditionBuilder, ProcessSelect, STATUS_HELP, StatusSelect } from '../conditions/ConditionBuilder.tsx';
import { type Inherited, shortValue, useElement } from '../model.ts';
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
  if (own === undefined && inherited)
    return (
      <LinkButton onClick={onOverride} disabled={disabled} title="Copy the inherited value into this element">
        Override
      </LinkButton>
    );
  if (own !== undefined)
    return (
      <ResetButton
        label={inherited ? 'Reset to the inherited value' : 'Remove'}
        onClick={onReset}
        disabled={disabled}
      />
    );
  return null;
}

function inheritedHelp(inherited: Inherited | undefined, own: unknown): ReactNode {
  if (!inherited) return undefined;
  return own === undefined
    ? `Inherited from ${inherited.from}: ${shortValue(inherited.value)}.`
    : `Overrides ${shortValue(inherited.value)} of ${inherited.from}.`;
}

const ACTION_HELP: Record<string, string> = {
  abort: 'The chain fails once the running processes end.',
  continue: 'The chain goes on; this failure does not count in its result.',
  retry: "The whole chain runs again, up to the chain's retries."
};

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
      <Section title="Retries and timeout" path="retries">
        <div className="grid grid-cols-2 gap-3">
          {show('retries') && (
            <FieldFrame
              label="Retries"
              path={['retries']}
              help={retries.inherited && retries.own === undefined ? `From ${retries.inherited.from}` : undefined}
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
                  label="Retries"
                  value={retries.own}
                  integer
                  placeholder={retries.inherited ? `inherited: ${shortValue(retries.inherited.value)}` : '0'}
                  fx={false}
                  onChange={next => set(['retries'], next)}
                />
              )}
            </FieldFrame>
          )}
          {show('retry_delay') && (
            <FieldFrame
              label="Retry delay"
              path={['retry_delay']}
              help={delay.inherited && delay.own === undefined ? `From ${delay.inherited.from}` : undefined}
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
                    label="Retry delay (ms)"
                    value={delay.own}
                    fx={false}
                    onChange={next => set(['retry_delay'], next)}
                  />
                ) : (
                  <PlainInput
                    id={ids.id}
                    describedBy={ids.describedBy}
                    value={delay.own as string | undefined}
                    placeholder={delay.inherited ? `inherited: ${shortValue(delay.inherited.value)}` : 'none'}
                    onChange={next => set(['retry_delay'], next)}
                  />
                )
              }
            </FieldFrame>
          )}
        </div>
        {show('timeout') && (
          <FieldFrame
            label="Timeout"
            path={['timeout']}
            deep
            help={
              inheritedHelp(timeout.inherited, timeout.own) ??
              'After this time the process is stopped: end (ends well) or error (fails, retried if it has retries). on_timeout fires in both.'
            }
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
                <JsonWidget value={timeout.own} label="Timeout" onChange={next => set(['timeout'], next)} />
              ) : (
                <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
                  <PlainInput
                    id={ids.id}
                    label="Timeout delay"
                    describedBy={ids.describedBy}
                    value={
                      ownTimeout ? (ownTimeout.delay === undefined ? undefined : String(ownTimeout.delay)) : undefined
                    }
                    placeholder={
                      inheritedTimeout
                        ? `inherited: ${String(inheritedTimeout.delay)} · ${String(inheritedTimeout.action ?? 'end')}`
                        : 'none'
                    }
                    onChange={next => {
                      if (next === undefined) set(['timeout'], undefined);
                      else set(['timeout', 'delay'], /^\d+$/.test(next) ? Number(next) : next);
                    }}
                  />
                  <SegmentedControl
                    label="Timeout action"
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
        <Section title="When it fails" path="chain_action_on_fail">
          <FieldFrame
            label="Chain action on fail"
            path={['chain_action_on_fail']}
            deep
            help={action.inherited && action.own === undefined ? `From ${action.inherited.from}` : undefined}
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
                  <Note tone="warning">A legacy form ({'{ "action": … }'}): edit it as JSON, or replace it.</Note>
                  <JsonWidget
                    value={action.own}
                    label="Chain action on fail"
                    onChange={next => set(['chain_action_on_fail'], next)}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <SegmentedControl
                    label="Chain action on fail"
                    size="sm"
                    fill
                    value={actionValue ?? ''}
                    onValueChange={next => set(['chain_action_on_fail'], next)}
                    options={['abort', 'continue', 'retry'].map(item => ({ value: item, label: item, disabled }))}
                  />
                  <Muted>
                    {actionValue === undefined && (
                      <span className="text-fg-3">{action.inherited ? 'Inherited · ' : 'Default · '}</span>
                    )}
                    {ACTION_HELP[effectiveAction] ?? `"${effectiveAction}" is a legacy value (end = abort).`}
                  </Muted>
                </div>
              )
            }
          </FieldFrame>
          {show('ignore_in_final_chain_status') && (
            <TriState
              name="ignore_in_final_chain_status"
              label="Leave out of the chain result"
              help={`Whether this failure is left out of the chain's result. Default: yes with continue, else no.`}
              inherited={inherit('ignore_in_final_chain_status')}
            />
          )}
          {show('notificate_only_last_fail') && (
            <TriState
              name="notificate_only_last_fail"
              label="Notify only the last fail"
              help="on_fail only for the last attempt, not for each retry."
              inherited={inherit('notificate_only_last_fail')}
            />
          )}
          {show('fail_on_child_fail') && !defaults && (
            <TriState
              name="fail_on_child_fail"
              label="Fail when a child fails"
              help="Fails when a chain or a row it started fails."
              inherited={undefined}
            />
          )}
        </Section>
      )}

      {(show('queue') || show('priority')) && !defaults && (
        <Section title="Queue" path="queue">
          <div className="grid grid-cols-[minmax(0,1fr)_92px] gap-3">
            <FieldFrame
              label="Queue"
              path={['queue']}
              actions={
                value.queue !== undefined ? (
                  <ResetButton label="Remove queue" onClick={() => set(['queue'], undefined)} disabled={disabled} />
                ) : undefined
              }
            >
              {ids => (
                <>
                  <PlainInput
                    id={ids.id}
                    describedBy={ids.describedBy}
                    value={typeof value.queue === 'string' ? value.queue : undefined}
                    placeholder="none"
                    list={listId}
                    onChange={next => set(['queue'], next)}
                  />
                  <Suggestions id={listId} values={queues} />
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
          <Muted>
            Holds a slot of the queue from its start to its end, retries included. Higher priority starts first.
          </Muted>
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
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const own = value[name];
  const current = own === true ? 'yes' : own === false ? 'no' : '';
  const inheritedText = inherited ? `Inherited ${inherited.value === true ? 'yes' : 'no'}` : 'Default';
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
              { value: 'yes', label: 'Yes', disabled },
              { value: 'no', label: 'No', disabled }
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
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const [builder, setBuilder] = useState(false);
  const own = value.depends_process;
  const processes = eligibleSources(nodes, node);
  const write = (next: unknown) => set(['depends_process'], next, 'Edit depends_process');

  if (node.placement.kind === 'sequence' && own === undefined) {
    return (
      <Muted>
        Step {node.step} of the sequence: it runs after{' '}
        {node.step === 1 ? 'the start of the chain' : `step ${(node.step ?? 2) - 1} ends well`}. A step cannot declare
        depends_process.
      </Muted>
    );
  }
  if (node.perRow && own === undefined) {
    return (
      <Muted>
        A for_each waits for its from process ({node.perRow.from ?? '?'}) and cannot declare depends_process.
      </Muted>
    );
  }

  const terms = simpleTerms(own);
  const form = node.dependency?.form ?? 'simple';
  if (form === 'opaque') {
    return (
      <div className="flex flex-col gap-1.5">
        <Note tone="warning">
          {node.dependency?.tree.kind === 'opaque'
            ? node.dependency.tree.reason
            : 'A form the engine does not read as written.'}
        </Note>
        <code className="block rounded-small bg-tile px-2 py-1.5 font-mono text-[11px] break-all text-fg-2">
          {JSON.stringify(own)}
        </code>
        <LinkButton onClick={() => onEditJson(['depends_process'])}>
          <Braces />
          Edit as JSON
        </LinkButton>
      </div>
    );
  }
  if (terms && !builder) {
    const setTerms = (next: SimpleTerm[]) => write(normalizeDependency(next));
    const unused = processes.filter(id => !terms.some(term => term.process === id));
    return (
      <div className="flex flex-col gap-1.5">
        {terms.length === 0 && <Muted>Nothing: it starts with the chain.</Muted>}
        {terms.map((term, index) => (
          <div key={`${term.process}:${index}`} className="flex flex-col gap-0.5">
            <div className="flex items-center gap-1">
              <ProcessSelect
                label={`Dependency ${index + 1}`}
                value={term.process}
                processes={[term.process, ...unused].filter(
                  (id, at, all) => all.indexOf(id) === at && processes.includes(id)
                )}
                onChange={process => setTerms(terms.map((other, at) => (at === index ? { ...other, process } : other)))}
              />
              <StatusSelect
                label={`Status of ${term.process}`}
                value={term.status}
                onChange={(status: DependencyStatus) =>
                  setTerms(terms.map((other, at) => (at === index ? { ...other, status } : other)))
                }
              />
              <IconButton
                size="sm"
                label={`Remove ${term.process}`}
                icon={<X />}
                disabled={disabled}
                onClick={() => setTerms(terms.filter((_, at) => at !== index))}
                className="size-6 text-fg-3"
              />
            </div>
            {term.status !== 'end' && <p className="pl-1 text-2xs text-fg-3">{STATUS_HELP[term.status]}</p>}
          </div>
        ))}
        <div className="flex items-center gap-1">
          {unused.length > 0 && (
            <Select
              key={terms.map(term => term.process).join(',')}
              size="sm"
              label="Add a dependency"
              placeholder="Add a dependency…"
              value={undefined}
              disabled={disabled}
              icon={<Plus />}
              onValueChange={process => setTerms([...terms, { process, status: 'end' }])}
              options={unused.map(id => ({ value: id, label: <span className="font-mono">{id}</span> }))}
              className="min-w-0 flex-1"
            />
          )}
          <LinkButton onClick={() => setBuilder(true)} disabled={disabled} title="ANY, nested groups, values">
            Condition…
          </LinkButton>
        </div>
        {terms.length > 1 && <Muted>All of them (ALL).</Muted>}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1.5">
      {node.join && (
        <p className="rounded-small bg-tile px-2 py-1.5 text-2xs text-fg-2">
          <span className="text-fg-3">Runs when </span>
          <span className="font-mono">{node.join.text}</span>
        </p>
      )}
      <ConditionBuilder
        value={own ?? []}
        context="depends_process"
        processes={processes}
        label="Depends on"
        onChange={next => write(next === undefined || (Array.isArray(next) && next.length === 0) ? undefined : next)}
        onEditJson={() => onEditJson(['depends_process'])}
      />
      {terms && <LinkButton onClick={() => setBuilder(false)}>Back to the list</LinkButton>}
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
              Add condition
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
                set([name], next, `Edit ${name}`);
              }
            }}
          />
        )
      }
    </FieldFrame>
  );
}
