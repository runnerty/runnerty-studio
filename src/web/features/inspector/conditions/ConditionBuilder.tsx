/**
 * The condition builder: a tree of groups (ALL = `$and`, ANY = `$or`) whose rows are "process + status"
 * (only in `depends_process`), "expression · operator · value", or "expression is true/false". It edits the
 * tree read by `parseCondition` and writes `conditionToJson` of it, so what it does not touch stays as written.
 * The engine reads only the first key of an object and the first operator of a comparison: the builder never
 * writes a second one, and offers "Wrap in ALL" when the file has one.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { Braces, Plus, X } from 'lucide-react';
import {
  COMPARISON_OPERATORS,
  DEPENDENCY_STATUSES,
  conditionToJson,
  parseCondition,
  type ConditionContext,
  type ConditionEntry,
  type ConditionNode,
  type DependencyStatus
} from '../../../../shared/model/index.ts';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  cn
} from '../../../ui/index.ts';
import { getT, modelField, useT } from '../../../i18n/index.ts';
import { ExpressionField } from '../../expr/index.ts';
import { Note, useFormEnv } from '../../forms/index.ts';
import { LinkButton } from '../parts.tsx';

const STATUS_LABELS = {
  end: 'status.end',
  fail: 'status.fail',
  finalized: 'status.finalized',
  ignored: 'status.ignored',
  running: 'status.running',
  stopped: 'status.stopped'
} as const satisfies Record<DependencyStatus, string>;

const STATUS_HELP = {
  end: 'statusHelp.end',
  fail: 'statusHelp.fail',
  finalized: 'statusHelp.finalized',
  ignored: 'statusHelp.ignored',
  running: 'statusHelp.running',
  stopped: 'statusHelp.stopped'
} as const satisfies Record<DependencyStatus, string>;

/** What a dependency status means for the process that waits: "ended well". */
export const statusLabel = (status: DependencyStatus): string => getT('inspector')(STATUS_LABELS[status]);

/** When a process that waits for a status runs, in a sentence. */
export const statusHelp = (status: DependencyStatus): string => getT('inspector')(STATUS_HELP[status]);

const OPERATOR_LABELS = {
  $eq: 'operator.eq',
  $ne: 'operator.ne',
  $gt: 'operator.gt',
  $gte: 'operator.gte',
  $lt: 'operator.lt',
  $lte: 'operator.lte',
  $in: 'operator.in',
  $nin: 'operator.nin',
  $match: 'operator.match'
} as const;

function operatorLabel(operator: string): string {
  return Object.hasOwn(OPERATOR_LABELS, operator)
    ? getT('inspector')(OPERATOR_LABELS[operator as keyof typeof OPERATOR_LABELS])
    : operator;
}

export interface ConditionBuilderProps {
  value: unknown;
  context: ConditionContext;
  onChange: (value: unknown) => void;
  /** Process ids a status row can name. */
  processes: string[];
  label: string;
  /** Opens the JSON tab at this condition. */
  onEditJson?: () => void;
}

export function ConditionBuilder({ value, context, onChange, processes, label, onEditJson }: ConditionBuilderProps) {
  const tree = parseCondition(value, context);
  const t = useT('inspector');
  const write = (next: ConditionNode | undefined) => onChange(next ? conditionToJson(next) : undefined);
  const env: BuilderEnv = { context, processes, onEditJson };
  if (isGroup(tree)) {
    return <GroupView node={tree} env={env} root label={label} onChange={write} onRemove={() => write(undefined)} />;
  }
  return (
    <div className="flex flex-col gap-1.5">
      <RowView node={tree} env={env} position={1} onChange={write} onRemove={() => write(undefined)} />
      {tree.kind !== 'opaque' && (
        <AddMenu
          env={env}
          label={t('condition.add')}
          onAdd={item => write({ kind: 'and', items: [tree, item], path: [], extra: [] })}
        />
      )}
    </div>
  );
}

interface BuilderEnv {
  context: ConditionContext;
  processes: string[];
  onEditJson?: () => void;
}

type GroupNode = Extract<ConditionNode, { kind: 'and' | 'or' | 'list' }>;

function isGroup(node: ConditionNode): node is GroupNode {
  return node.kind === 'and' || node.kind === 'or' || node.kind === 'list';
}

/** A new row of a kind. */
function newRow(kind: 'status' | 'compare' | 'truth' | 'group', env: BuilderEnv): ConditionNode {
  switch (kind) {
    case 'status':
      return { kind: 'status', status: 'end', process: env.processes[0] ?? '', path: [], extra: [] };
    case 'compare':
      return {
        kind: 'compare',
        expression: '@GV(NAME)',
        operator: '$eq',
        operand: '',
        implicit: false,
        path: [],
        extra: [],
        extraOperators: []
      };
    case 'truth':
      return { kind: 'truth', truth: true, expression: '@GV(NAME)', path: [], extra: [] };
    case 'group':
      return {
        kind: 'or',
        items: [newRow(env.context === 'depends_process' ? 'status' : 'compare', env)],
        path: [],
        extra: []
      };
  }
}

/** The ignored parts of a row turned into rows of a `$and` the engine reads. */
function wrapInAll(node: ConditionNode, context: ConditionContext): ConditionNode {
  const items: ConditionNode[] = [];
  if (node.kind === 'compare') {
    items.push({ ...node, extra: [], extraOperators: [] });
    for (const [operator, operand] of node.extraOperators)
      items.push({ ...node, operator, operand, implicit: false, extra: [], extraOperators: [] });
  } else if ('extra' in node) items.push({ ...node, extra: [] } as ConditionNode);
  const extra: ConditionEntry[] = 'extra' in node ? node.extra : [];
  for (const [key, value] of extra) items.push(parseCondition({ [key]: value }, context));
  return { kind: 'and', items, path: [], extra: [] };
}

function hasIgnored(node: ConditionNode): boolean {
  if (node.kind === 'compare') return node.extra.length > 0 || node.extraOperators.length > 0;
  return 'extra' in node && node.extra.length > 0;
}

function IgnoredWarning({ node, onWrap }: { node: ConditionNode; onWrap: () => void }) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  const names =
    node.kind === 'compare'
      ? [...node.extraOperators.map(([key]) => key), ...node.extra.map(([key]) => key)]
      : 'extra' in node
        ? node.extra.map(([key]) => key)
        : [];
  return (
    <Note tone="warning">
      <span>
        {t.rich(node.kind === 'compare' && node.extraOperators.length ? 'ignored.operator' : 'ignored.key', {
          count: names.length,
          names: names.join(', '),
          code: text => <code className="font-mono">{text}</code>
        })}
      </span>
      <div className="mt-1">
        <LinkButton onClick={onWrap} disabled={disabled} tone="accent">
          {t('builder.wrapInAll')}
        </LinkButton>
      </div>
    </Note>
  );
}

// ───────────────────────────── Groups ─────────────────────────────

function GroupView({
  node,
  env,
  root,
  label,
  position,
  onChange,
  onRemove
}: {
  node: GroupNode;
  env: BuilderEnv;
  root?: boolean;
  label: string;
  /** Number of the group among the rows of its parent (names its Remove button). */
  position?: number;
  onChange: (node: ConditionNode | undefined) => void;
  onRemove: () => void;
}) {
  const t = useT('inspector');
  const common = useT('common');
  const { disabled } = useFormEnv();
  const mode = node.kind === 'or' ? 'or' : 'and';
  const setItems = (items: ConditionNode[]) => {
    if (items.length === 0) return onChange(undefined);
    if (node.kind === 'list') {
      // A list holds plain ids: anything else makes it a $and of status rows.
      if (items.every(item => item.kind === 'ref')) return onChange({ ...node, items });
      return onChange({ kind: 'and', items: items.map(toStatus), path: node.path, extra: [] });
    }
    onChange({ ...node, items });
  };
  return (
    <div
      className={cn(
        'flex flex-col gap-1.5 rounded-control border border-line p-2',
        root ? 'bg-transparent' : 'bg-[color-mix(in_srgb,var(--rs-ink)_1.5%,transparent)]'
      )}
    >
      <div className="flex items-center gap-2">
        <SegmentedControl
          label={t('builder.combine', { label })}
          size="sm"
          value={mode}
          onValueChange={next => {
            if (next === mode) return;
            if (next === 'or')
              onChange({
                kind: 'or',
                items: node.items.map(toStatus),
                path: node.path,
                extra: 'extra' in node ? node.extra : []
              });
            else
              onChange({ kind: 'and', items: node.items, path: node.path, extra: 'extra' in node ? node.extra : [] });
          }}
          options={[
            { value: 'and', label: 'ALL', disabled },
            { value: 'or', label: 'ANY', disabled }
          ]}
        />
        <span className="min-w-0 flex-1 truncate text-2xs text-fg-3">
          {t(mode === 'and' ? 'builder.all' : 'builder.any')}
        </span>
        {!root && (
          <IconButton
            size="sm"
            label={position ? t('builder.removeGroupN', { number: position }) : t('builder.removeGroup')}
            icon={<X />}
            onClick={onRemove}
            disabled={disabled}
            className="size-6"
          />
        )}
      </div>
      {'extra' in node && node.extra.length > 0 && (
        <IgnoredWarning node={node} onWrap={() => onChange(wrapInAll(node, env.context))} />
      )}
      <div className="flex flex-col gap-1.5">
        {node.items.map((item, index) => {
          const replace = (next: ConditionNode | undefined) =>
            setItems(
              next
                ? node.items.map((other, at) => (at === index ? next : other))
                : node.items.filter((_, at) => at !== index)
            );
          return isGroup(item) ? (
            <GroupView
              key={index}
              node={item}
              env={env}
              label={label}
              position={index + 1}
              onChange={replace}
              onRemove={() => replace(undefined)}
            />
          ) : (
            <RowView
              key={index}
              node={item}
              env={env}
              position={index + 1}
              onChange={replace}
              onRemove={() => replace(undefined)}
            />
          );
        })}
      </div>
      <AddMenu env={env} label={common('action.add')} onAdd={item => setItems([...node.items, item])} />
    </div>
  );
}

function toStatus(node: ConditionNode): ConditionNode {
  return node.kind === 'ref'
    ? { kind: 'status', status: 'end', process: node.process, path: node.path, extra: [] }
    : node;
}

function AddMenu({ env, label, onAdd }: { env: BuilderEnv; label: string; onAdd: (node: ConditionNode) => void }) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild disabled={disabled}>
        <button
          type="button"
          className="inline-flex h-6 items-center gap-1 self-start rounded-[6px] px-1.5 text-2xs font-medium text-fg-2 hover:bg-tile hover:text-fg data-[state=open]:bg-tile disabled:opacity-40 [&_svg]:size-3"
        >
          <Plus />
          {label}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {env.context === 'depends_process' && (
          <DropdownMenuItem onSelect={() => onAdd(newRow('status', env))}>{t('builder.addStatus')}</DropdownMenuItem>
        )}
        <DropdownMenuItem onSelect={() => onAdd(newRow('compare', env))}>{t('builder.addCompare')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAdd(newRow('truth', env))}>{t('builder.addTruth')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => onAdd(newRow('group', env))}>{t('builder.addGroup')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ───────────────────────────── Rows ─────────────────────────────

function RowFrame({
  children,
  onRemove,
  warning,
  position
}: {
  children: ReactNode;
  onRemove: () => void;
  warning?: ReactNode;
  position: number;
}) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  return (
    <div
      role="group"
      aria-label={t('builder.row', { number: position })}
      className="flex flex-col gap-1 rounded-[7px] bg-tile/60 p-1.5 ring-1 ring-line"
    >
      <div className="flex items-start gap-1">
        <div className="flex min-w-0 flex-1 flex-col gap-1">{children}</div>
        <IconButton
          size="sm"
          label={t('builder.removeRow', { number: position })}
          icon={<X />}
          onClick={onRemove}
          disabled={disabled}
          className="size-6 text-fg-3"
        />
      </div>
      {warning}
    </div>
  );
}

export function ProcessSelect({
  value,
  processes,
  onChange,
  label
}: {
  value: string;
  processes: string[];
  onChange: (id: string) => void;
  label: string;
}) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  const options = processes.map(id => ({ value: id, label: <span className="font-mono">{id}</span> }));
  if (value && !processes.includes(value))
    options.push({
      value,
      label: <span className="font-mono text-error">{t('builder.notInScope', { id: value })}</span>
    });
  return (
    <Select
      size="sm"
      label={label}
      value={value || undefined}
      placeholder={t('builder.process')}
      disabled={disabled}
      onValueChange={onChange}
      options={options}
      className="min-w-0 flex-1"
    />
  );
}

export function StatusSelect({
  value,
  onChange,
  label
}: {
  value: DependencyStatus;
  onChange: (status: DependencyStatus) => void;
  label: string;
}) {
  const { disabled } = useFormEnv();
  return (
    <Select
      size="sm"
      label={label}
      value={value}
      disabled={disabled}
      onValueChange={next => onChange(next as DependencyStatus)}
      options={DEPENDENCY_STATUSES.map(status => ({ value: status, label: statusLabel(status), hint: `$${status}` }))}
      className="w-[118px] shrink-0"
    />
  );
}

function RowView({
  node,
  env,
  position,
  onChange,
  onRemove
}: {
  node: ConditionNode;
  env: BuilderEnv;
  position: number;
  onChange: (node: ConditionNode | undefined) => void;
  onRemove: () => void;
}) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  const warning = hasIgnored(node) ? (
    <IgnoredWarning node={node} onWrap={() => onChange(wrapInAll(node, env.context))} />
  ) : undefined;
  switch (node.kind) {
    case 'ref':
    case 'status': {
      const status = node.kind === 'ref' ? 'end' : node.status;
      return (
        <RowFrame onRemove={onRemove} warning={warning} position={position}>
          <div className="flex items-center gap-1">
            <ProcessSelect
              label={t('builder.process')}
              value={node.process}
              processes={env.processes}
              onChange={process => onChange({ ...node, process })}
            />
            <StatusSelect
              label={t('depends.statusOf', { process: node.process })}
              value={status}
              onChange={next =>
                onChange(
                  node.kind === 'ref' && next === 'end'
                    ? node
                    : {
                        kind: 'status',
                        status: next,
                        process: node.process,
                        path: node.path,
                        extra: node.kind === 'status' ? node.extra : []
                      }
                )
              }
            />
          </div>
        </RowFrame>
      );
    }
    case 'compare':
      return (
        <RowFrame onRemove={onRemove} warning={warning} position={position}>
          <ExpressionField
            value={node.expression}
            label={t('field.expression')}
            disabled={disabled}
            placeholder="@OUT(PROCESS, name)"
            onChange={expression => onChange({ ...node, expression })}
          />
          <div className="flex items-start gap-1">
            <Select
              size="sm"
              label={t('builder.operator')}
              value={node.operator}
              disabled={disabled}
              onValueChange={operator =>
                onChange({ ...node, operator, implicit: false, operand: operandFor(operator, node.operand) })
              }
              options={[
                ...COMPARISON_OPERATORS.map(op => ({ value: op, label: operatorLabel(op) })),
                ...(COMPARISON_OPERATORS.includes(node.operator)
                  ? []
                  : [{ value: node.operator, label: node.operator }])
              ]}
              className="w-[112px] shrink-0"
            />
            <div className="min-w-0 flex-1">
              <OperandInput
                operator={node.operator}
                value={node.operand}
                onChange={operand => onChange({ ...node, operand, implicit: false })}
              />
            </div>
          </div>
        </RowFrame>
      );
    case 'truth':
      return (
        <RowFrame onRemove={onRemove} warning={warning} position={position}>
          {typeof node.expression === 'string' ? (
            <ExpressionField
              value={node.expression}
              label={t('field.expression')}
              disabled={disabled}
              placeholder="@GV(FORCE)"
              onChange={expression => onChange({ ...node, expression })}
            />
          ) : (
            <code className="font-mono text-2xs text-fg-2">{JSON.stringify(node.expression)}</code>
          )}
          <SegmentedControl
            label={t('builder.is')}
            size="sm"
            value={node.truth ? 'true' : 'false'}
            onValueChange={next => onChange({ ...node, truth: next === 'true' })}
            options={[
              { value: 'true', label: t('builder.isTrue'), disabled },
              { value: 'false', label: t('builder.isFalse'), disabled }
            ]}
            className="self-start"
          />
        </RowFrame>
      );
    case 'opaque':
      return (
        <RowFrame onRemove={onRemove} position={position}>
          <code className="block rounded-small bg-canvas px-2 py-1 font-mono text-[11px] break-all text-fg-2">
            {JSON.stringify(node.value)}
          </code>
          <p className="text-2xs text-warning">{modelField(node, 'reason')}</p>
          {env.onEditJson && (
            <LinkButton onClick={env.onEditJson}>
              <Braces />
              {t('editAsJson')}
            </LinkButton>
          )}
        </RowFrame>
      );
    default:
      return null;
  }
}

const NUMERIC = /^-?(\d+\.?\d*|\.\d+)$/;

/** A list for $in/$nin, a single value otherwise. */
function operandFor(operator: string, operand: unknown): unknown {
  const list = operator === '$in' || operator === '$nin';
  if (list && !Array.isArray(operand)) return operand === '' || operand === undefined ? [] : [operand];
  if (!list && Array.isArray(operand)) return operand[0] ?? '';
  return operand;
}

/** Texts stay texts; a number typed where there was a number (or nothing) is written as a number. */
function typed(text: string, previous: unknown): unknown {
  const keepText = typeof previous === 'string' && previous !== '';
  return !keepText && NUMERIC.test(text.trim()) ? Number(text.trim()) : text;
}

function OperandInput({
  operator,
  value,
  onChange
}: {
  operator: string;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  const list = operator === '$in' || operator === '$nin';
  if (list) return <ListOperand value={value} onChange={onChange} />;
  if (value !== null && typeof value === 'object')
    return <code className="block font-mono text-[11px] text-fg-2">{JSON.stringify(value)}</code>;
  return (
    <ExpressionField
      value={typeof value === 'string' ? value : value === undefined ? '' : String(value)}
      label={t('field.value')}
      bare
      disabled={disabled}
      placeholder={operator === '$match' ? '^INV' : t('builder.valuePlaceholder')}
      onChange={text => onChange(typed(text, value))}
    />
  );
}

/** `a, b, 3` ↔ `["a", "b", 3]` (texts that hold a comma are edited as JSON). */
function ListOperand({ value, onChange }: { value: unknown; onChange: (value: unknown) => void }) {
  const t = useT('inspector');
  const { disabled } = useFormEnv();
  const items = Array.isArray(value) ? value : [];
  const plain = items.every(item => typeof item === 'number' || (typeof item === 'string' && !item.includes(',')));
  const shown = plain ? items.map(String).join(', ') : JSON.stringify(items);
  const [text, setText] = useState(shown);
  const [lastShown, setLastShown] = useState(shown);
  if (shown !== lastShown) {
    setLastShown(shown);
    setText(shown);
  }
  return (
    <Input
      size="sm"
      mono
      aria-label={t('builder.listValues')}
      placeholder="a, b, c"
      disabled={disabled}
      value={text}
      onChange={event => {
        const next = event.target.value;
        setText(next);
        if (!plain) {
          try {
            const parsed = JSON.parse(next) as unknown;
            if (Array.isArray(parsed)) onChange(parsed);
          } catch {
            // (written when it is valid)
          }
          return;
        }
        const parts = next
          .split(',')
          .map(part => part.trim())
          .filter(part => part !== '');
        onChange(
          parts.map((part, index) => typed(part, items[index] ?? (typeof items[0] === 'string' ? 'x' : undefined)))
        );
      }}
    />
  );
}
