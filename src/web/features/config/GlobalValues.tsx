import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, List, Pencil, Plus, Trash2, TriangleAlert, Variable, X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../shared/jsonedit.ts';
import {
  addGlobalGroup,
  globalValues,
  removeGlobalGroup,
  removeGlobalValue,
  renameGlobalGroup,
  renameGlobalValue,
  setGlobalValue,
  type GlobalValueEntry,
  type OperationResult,
  type ProcessReference
} from '../../../shared/model/index.ts';
import { Badge, Button, Card, Dialog, EmptyState, IconButton, Input, Tooltip, cn } from '../../ui/index.ts';
import { EnumWidget, FieldFrame, JsonWidget, Note, PlainInput, TextWidget, useFormEnv } from '../forms/index.ts';
import { useConfig } from './model.tsx';
import { CopyText, Explain, SectionHeader } from './parts.tsx';

const NAME = /^[A-Za-z0-9_-]+$/;

interface PendingConfirm {
  title: string;
  description: string;
  confirmLabel: string;
  references: ProcessReference[];
  result: OperationResult;
  label: string;
}

/** `global_values`: groups of values every chain reads as `@GV(group_key)`. */
export function GlobalValuesSection() {
  const { config, editor, writable, apply, doc } = useConfig();
  const project = editor.project;
  const entries = useMemo(() => globalValues(editor.doc), [editor.doc]);
  const raw = config.global_values;
  const groups = useMemo(() => {
    const map = new Map<string, GlobalValueEntry[]>();
    for (const entry of entries) map.set(entry.group, [...(map.get(entry.group) ?? []), entry]);
    // Empty groups (no values yet) are not in the flat list.
    const items = Array.isArray(raw) ? raw : isObject(raw) ? [raw] : [];
    for (const item of items)
      if (isObject(item)) for (const group of Object.keys(item)) if (!map.has(group)) map.set(group, []);
    return [...map.entries()];
  }, [entries, raw]);
  const readers = useMemo(() => {
    const map = new Map<string, ProcessReference[]>();
    for (const entry of entries) {
      if (!entry.key) continue;
      const result = renameGlobalValue(editor.doc, entry.group, entry.key, entry.key, project);
      map.set(entry.name, result.ok ? (result.remaining ?? []) : []);
    }
    return map;
  }, [entries, editor.doc, project]);
  const [confirm, setConfirm] = useState<PendingConfirm | null>(null);
  const [reset, setReset] = useState(0);
  const [newGroup, setNewGroup] = useState('');
  const [groupError, setGroupError] = useState<string | null>(null);

  /** Applies a result; when it lists readers that are not rewritten, asks first. */
  const applyChecked = (result: OperationResult, label: string, title: string, confirmLabel: string) => {
    if (result.ok && result.remaining && result.remaining.length > 0) {
      setConfirm({
        title,
        confirmLabel,
        label,
        result,
        references: result.remaining,
        description:
          'These read the old name and are not rewritten (an expression may build the name): change them by hand.'
      });
      return;
    }
    apply(result, { label });
  };

  const addGroup = () => {
    const name = newGroup.trim();
    if (!NAME.test(name)) {
      setGroupError('Letters, digits, "_" and "-".');
      return;
    }
    const result = apply(addGlobalGroup(doc(), name), { silent: true });
    if (!result.ok) setGroupError(result.message);
    else {
      setNewGroup('');
      setGroupError(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Global values"
        description="Values every chain reads as @GV(group_key). A chain's custom_values with the same name win; values sent from outside never override them."
      />
      {raw !== undefined && !Array.isArray(raw) && !isObject(raw) && (
        <Note tone="warning">"global_values" is neither a list nor an object: fix it in the JSON view.</Note>
      )}
      {groups.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Variable />}
            title="No global values"
            description="Paths, hosts, lists of codes… anything several chains read. Start with a group."
          />
        </Card>
      ) : (
        groups.map(([group, list]) => (
          <GroupCard
            key={group}
            group={group}
            entries={list}
            readers={readers}
            onApply={applyChecked}
            taken={groups.map(([name]) => name)}
            reset={reset}
          />
        ))
      )}
      <Card className="flex flex-wrap items-center gap-2 px-4 py-3">
        <span className="text-xs font-medium text-fg-2">New group</span>
        <Input
          size="sm"
          mono
          className="w-52"
          placeholder="paths"
          aria-label="Name of the new group"
          value={newGroup}
          disabled={!writable}
          aria-invalid={Boolean(groupError)}
          onChange={event => {
            setNewGroup(event.target.value);
            setGroupError(null);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') addGroup();
          }}
        />
        <Button size="sm" icon={<Plus />} disabled={!writable || !newGroup.trim()} onClick={addGroup}>
          Add group
        </Button>
        {groupError && <span className="text-2xs text-error">{groupError}</span>}
        <Explain className="basis-full">
          A group holds values: <span className="font-mono">paths</span> with <span className="font-mono">exports</span>{' '}
          is read as <span className="font-mono">@GV(paths_exports)</span>.
        </Explain>
      </Card>
      <ConfirmRemaining
        pending={confirm}
        onClose={() => {
          setConfirm(null);
          setReset(value => value + 1);
        }}
        onConfirm={() => {
          if (confirm) apply(confirm.result, { label: confirm.label });
          setConfirm(null);
        }}
      />
    </div>
  );
}

function GroupCard({
  group,
  entries,
  readers,
  onApply,
  taken,
  reset
}: {
  group: string;
  entries: GlobalValueEntry[];
  readers: Map<string, ProcessReference[]>;
  onApply: (result: OperationResult, label: string, title: string, confirmLabel: string) => void;
  taken: string[];
  reset: number;
}) {
  const { doc, editor, writable, apply } = useConfig();
  const [renaming, setRenaming] = useState(false);
  const single = entries.length === 1 && entries[0].key === '';
  const keys = entries.map(entry => entry.key);
  const add = (list: boolean) => {
    let key = list ? 'list' : 'value';
    for (let n = 2; keys.includes(key); n++) key = `${list ? 'list' : 'value'}_${n}`;
    apply(
      setGlobalValue(doc(), group, key, list ? { format: 'text', value: [], quotechar: "'", delimiter: ',' } : ''),
      { label: `Add @GV(${group}_${key})` }
    );
  };
  return (
    <Card data-field-path={`global_values.${group}`}>
      <header className="flex items-center gap-2 border-b border-line px-4 py-2.5">
        {renaming ? (
          <InlineName
            initial={group}
            label={`Rename the group ${group}`}
            taken={taken.filter(name => name !== group)}
            onCancel={() => setRenaming(false)}
            onCommit={next => {
              setRenaming(false);
              if (next === group) return;
              onApply(
                renameGlobalGroup(doc(), group, next, editor.project),
                `Rename group ${group}`,
                `Rename the group ${group} to ${next}`,
                'Rename'
              );
            }}
          />
        ) : (
          <>
            <h3 className="font-mono text-[13px] font-semibold text-fg">{group}</h3>
            <Badge>{single ? 'value' : entries.length}</Badge>
            {!single && (
              <Tooltip content="Rename the group">
                <IconButton
                  size="sm"
                  label="Rename the group"
                  icon={<Pencil />}
                  disabled={!writable}
                  onClick={() => setRenaming(true)}
                />
              </Tooltip>
            )}
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          {!single && (
            <>
              <Button size="sm" variant="subtle" icon={<Plus />} disabled={!writable} onClick={() => add(false)}>
                Value
              </Button>
              <Tooltip content="A list written as text: 'ES','PT' (format, quote char, delimiter)">
                <Button size="sm" variant="subtle" icon={<List />} disabled={!writable} onClick={() => add(true)}>
                  List
                </Button>
              </Tooltip>
            </>
          )}
          <Tooltip content="Remove the group and its values">
            <IconButton
              size="sm"
              label={`Remove the group ${group}`}
              icon={<Trash2 />}
              disabled={!writable}
              onClick={() =>
                onApply(
                  removeGlobalGroup(doc(), group, editor.project),
                  `Remove group ${group}`,
                  `Remove the group ${group}`,
                  'Remove'
                )
              }
            />
          </Tooltip>
        </div>
      </header>
      {single ? (
        <Note className="m-4" tone="warning">
          "{group}" is a value, not a group: the engine reads values inside groups. Edit it in the JSON view.
        </Note>
      ) : entries.length === 0 ? (
        <p className="px-4 py-3 text-xs text-fg-3">No values yet.</p>
      ) : (
        <ul className="divide-y divide-line">
          {entries.map(entry => (
            <ValueRow
              key={entry.key}
              entry={entry}
              keys={keys}
              readers={readers.get(entry.name) ?? []}
              onApply={onApply}
              reset={reset}
            />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ValueRow({
  entry,
  keys,
  readers,
  onApply,
  reset
}: {
  entry: GlobalValueEntry;
  keys: string[];
  readers: ProcessReference[];
  onApply: (result: OperationResult, label: string, title: string, confirmLabel: string) => void;
  reset: number;
}) {
  const { doc, editor, writable } = useConfig();
  const relative = entry.path.slice(editor.doc.path.length);
  const read = `@GV(${entry.name})`;
  return (
    <li className="grid grid-cols-[minmax(120px,180px)_minmax(0,1fr)_auto] items-start gap-3 px-4 py-2.5">
      <div className="flex min-w-0 flex-col gap-1 pt-0.5">
        <KeyCell
          value={entry.key}
          taken={keys.filter(key => key !== entry.key)}
          disabled={!writable}
          reset={reset}
          onRename={next =>
            onApply(
              renameGlobalValue(doc(), entry.group, entry.key, next, editor.project),
              `Rename @GV(${entry.name})`,
              `Rename ${read} to @GV(${entry.group}_${next})`,
              'Rename'
            )
          }
        />
        <span className="text-2xs text-fg-3">
          {readers.length ? `read in ${readers.length} place${readers.length === 1 ? '' : 's'}` : 'not read'}
        </span>
      </div>
      <ValueEditor path={relative} value={entry.value} name={entry.name} />
      <div className="flex items-center gap-1 pt-0.5">
        <CopyText text={read} />
        <IconButton
          size="sm"
          label={`Remove ${read}`}
          icon={<X />}
          disabled={!writable}
          className="text-fg-3"
          onClick={() =>
            onApply(
              removeGlobalValue(doc(), entry.group, entry.key, editor.project),
              `Remove ${read}`,
              `Remove ${read}`,
              'Remove'
            )
          }
        />
      </div>
    </li>
  );
}

/** The value of a global value: a text (with expressions), the `{ format, value, quotechar, delimiter }` form, or JSON. */
function ValueEditor({ path, value, name }: { path: JsonPath; value: unknown; name: string }) {
  const { set } = useConfig();
  const label = `Value of @GV(${name})`;
  if (typeof value === 'string')
    return (
      <FieldFrame label={label} labelHidden path={path}>
        {ids => (
          <TextWidget value={value} label={label} labelledBy={ids.labelId} onChange={next => set(path, next ?? '')} />
        )}
      </FieldFrame>
    );
  if (isObject(value) && 'format' in value) return <FormattedValue path={path} value={value} name={name} />;
  return (
    <FieldFrame label={label} labelHidden path={path} deep>
      {() => <JsonWidget value={value} label={label} onChange={next => set(path, next)} />}
    </FieldFrame>
  );
}

function FormattedValue({ path, value, name }: { path: JsonPath; value: Record<string, unknown>; name: string }) {
  const { set } = useConfig();
  const format = typeof value.format === 'string' ? value.format : undefined;
  const known = ['format', 'value', 'quotechar', 'delimiter'];
  const others = Object.keys(value).filter(key => !known.includes(key));
  return (
    <div className="flex flex-col gap-2.5 rounded-control border border-line bg-tile/50 p-2.5">
      <div className="grid grid-cols-[minmax(0,1fr)_88px_88px] gap-2">
        <FieldFrame label="Format" path={[...path, 'format']}>
          {ids => (
            <EnumWidget
              id={ids.id}
              label={`Format of @GV(${name})`}
              value={format}
              fx={false}
              segmented
              options={[
                { value: 'text', label: 'text' },
                { value: 'json', label: 'json' }
              ]}
              onChange={next => set([...path, 'format'], next)}
            />
          )}
        </FieldFrame>
        {format !== 'json' && (
          <>
            <FieldFrame label="Quote" path={[...path, 'quotechar']}>
              {ids => (
                <PlainInput
                  id={ids.id}
                  value={typeof value.quotechar === 'string' ? value.quotechar : undefined}
                  placeholder="'"
                  onChange={next => set([...path, 'quotechar'], next)}
                />
              )}
            </FieldFrame>
            <FieldFrame label="Delimiter" path={[...path, 'delimiter']}>
              {ids => (
                <PlainInput
                  id={ids.id}
                  value={typeof value.delimiter === 'string' ? value.delimiter : undefined}
                  placeholder=","
                  onChange={next => set([...path, 'delimiter'], next)}
                />
              )}
            </FieldFrame>
          </>
        )}
      </div>
      <FieldFrame
        label="Value"
        path={[...path, 'value']}
        deep
        help={
          format === 'json'
            ? 'Read as JSON text, with its expressions resolved.'
            : `A list is read as one text: ${listExample(value)}.`
        }
      >
        {() => (
          <JsonWidget
            value={value.value}
            label={`Value of @GV(${name})`}
            onChange={next => set([...path, 'value'], next)}
          />
        )}
      </FieldFrame>
      {others.length > 0 && (
        <Explain>Also written: {others.join(', ')} (kept as they are; edit them in the JSON view).</Explain>
      )}
    </div>
  );
}

/** How the engine writes a text list: `'ES','PT'`. */
function listExample(value: Record<string, unknown>): string {
  const quote = typeof value.quotechar === 'string' ? value.quotechar : '';
  const delimiter = typeof value.delimiter === 'string' ? value.delimiter : ',';
  const items = Array.isArray(value.value) && value.value.length ? value.value.slice(0, 3) : ['A', 'B'];
  return items.map(item => `${quote}${String(item)}${quote}`).join(delimiter);
}

/** The key of a value: edited here, renamed on Enter or when the field loses focus. */
function KeyCell({
  value,
  taken,
  disabled,
  reset,
  onRename
}: {
  value: string;
  taken: string[];
  disabled: boolean;
  /** Changes when a rename was cancelled: the field shows the name again. */
  reset: number;
  onRename: (next: string) => void;
}) {
  const [text, setText] = useState(value);
  // The name asked for last: blur after Enter does not ask again.
  const asked = useRef<string | null>(null);
  useEffect(() => {
    setText(value);
    asked.current = null;
  }, [value, reset]);
  const trimmed = text.trim();
  const problem = !NAME.test(trimmed)
    ? 'Letters, digits, "_" and "-".'
    : taken.includes(trimmed)
      ? 'Already in this group.'
      : null;
  const commit = () => {
    if (trimmed === value || asked.current === trimmed) return;
    if (problem) {
      setText(value);
      return;
    }
    asked.current = trimmed;
    onRename(trimmed);
  };
  return (
    <div className="flex flex-col gap-0.5">
      <Input
        size="sm"
        mono
        aria-label={`Name of ${value}`}
        value={text}
        disabled={disabled}
        aria-invalid={trimmed !== value && Boolean(problem)}
        onChange={event => {
          setText(event.target.value);
          asked.current = null;
        }}
        onBlur={commit}
        onKeyDown={event => {
          // After the key event: a dialog that opens during it would lose the focus and close.
          if (event.key === 'Enter') window.setTimeout(commit, 0);
          if (event.key === 'Escape') setText(value);
        }}
      />
      {trimmed !== value && problem && <span className="text-2xs text-error">{problem}</span>}
    </div>
  );
}

function InlineName({
  initial,
  label,
  taken,
  onCommit,
  onCancel
}: {
  initial: string;
  label: string;
  taken: string[];
  onCommit: (next: string) => void;
  onCancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const { disabled } = useFormEnv();
  const trimmed = text.trim();
  const problem = !NAME.test(trimmed) ? 'Letters, digits, "_" and "-".' : taken.includes(trimmed) ? 'Taken.' : null;
  return (
    <div className="flex items-center gap-1.5">
      <Input
        size="sm"
        mono
        autoFocus
        className="w-48"
        aria-label={label}
        value={text}
        disabled={disabled}
        aria-invalid={Boolean(problem)}
        onChange={event => setText(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !problem) window.setTimeout(() => onCommit(trimmed), 0);
          if (event.key === 'Escape') onCancel();
        }}
      />
      <IconButton
        size="sm"
        label="Rename"
        icon={<Check />}
        disabled={Boolean(problem)}
        onClick={() => onCommit(trimmed)}
      />
      <IconButton size="sm" label="Cancel" icon={<X />} onClick={onCancel} />
      {problem && <span className="text-2xs text-error">{problem}</span>}
    </div>
  );
}

/** "These read the old name and are not rewritten": the readers, before a rename or removal is applied. */
export function ConfirmRemaining({
  pending,
  onClose,
  onConfirm
}: {
  pending: PendingConfirm | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={pending !== null}
      onOpenChange={open => !open && onClose()}
      size="lg"
      tone="warning"
      icon={<TriangleAlert />}
      title={pending?.title ?? ''}
      description={pending?.description}
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={onConfirm}>
            {pending?.confirmLabel ?? 'Apply'}
          </Button>
        </>
      }
    >
      <ul className="flex flex-col gap-1">
        {(pending?.references ?? []).map((reference, index) => (
          <li key={index} className={cn('flex min-w-0 items-baseline gap-2 text-2xs')}>
            <span className="shrink-0 font-mono text-fg-2">
              {reference.fileId}
              {reference.line > 0 ? `:${reference.line}` : ''}
            </span>
            <span className="min-w-0 truncate font-mono text-fg-3">{reference.text}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
