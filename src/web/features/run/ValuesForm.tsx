/**
 * The values of a run as a form: one field per name the chain reads that nothing defines (from `runnerty expr` of
 * its processes, on disk), "Other values" as JSON for the rest; input values of an iterable chain as a table of
 * elements; and the sets of values saved by name for the chain. Each editor has a Form and a JSON view of the
 * same text (the JSON text is the source of truth).
 */
import { useId, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderLock, Plus, Save, Trash2, X } from 'lucide-react';
import type { ChainRead, ChainReads, ValueSet, ValueSetList } from '../../../shared/api.ts';
import { api, errorMessage } from '../../client/client.ts';
import { useDocuments } from '../../store/documents.ts';
import {
  Button,
  CodeEditor,
  IconButton,
  InfoTip,
  Input,
  SegmentedControl,
  Select,
  Skeleton,
  cn
} from '../../ui/index.ts';
import { announce } from '../../ui/announce.tsx';
import { useT } from '../../i18n/index.ts';
import {
  columnsOf,
  editAs,
  elementsOfText,
  missingRequired,
  otherValues,
  parseJsonValue,
  textOfElements,
  textOfValues,
  valuesOfText,
  withCell,
  withOtherValues,
  withValue,
  type Values
} from './values.ts';

export type ValuesView = 'form' | 'json';

/** What the chain reads, from the files on disk (asked again when they change). */
export function useChainReads(chainId: string) {
  const diskRevision = useDocuments(s => s.diskRevision);
  return useQuery<ChainReads>({
    queryKey: ['chain-reads', chainId, diskRevision],
    queryFn: ({ signal }) => api.chainReads(chainId, signal),
    staleTime: 30_000,
    retry: false
  });
}

const sameJson = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/**
 * A value edited as text, or as JSON when it is not a text (it keeps its type). The JSON being typed is kept while
 * it is not valid; a valid one is given at once.
 */
function ValueInput({
  value,
  onChange,
  label,
  id,
  describedBy,
  required,
  className
}: {
  value: unknown;
  onChange: (value: unknown) => void;
  label?: string;
  id?: string;
  describedBy?: string;
  required?: boolean;
  className?: string;
}) {
  const t = useT('run');
  const [draft, setDraft] = useState<string | null>(null);
  const errorId = useId();
  if (editAs(value) === 'text' && draft === null)
    return (
      <Input
        id={id}
        size="sm"
        mono
        value={typeof value === 'string' ? value : ''}
        aria-label={label}
        aria-describedby={describedBy}
        aria-required={required || undefined}
        className={className}
        onChange={event => onChange(event.target.value === '' ? undefined : event.target.value)}
      />
    );
  const parsed = draft === null ? undefined : parseJsonValue(draft);
  // (a draft that is valid but no longer the value was replaced from outside: the value wins)
  const shown = draft !== null && (!parsed?.ok || sameJson(parsed.value, value)) ? draft : JSON.stringify(value);
  const invalid = parsed !== undefined && !parsed.ok;
  return (
    <span className={cn('flex min-w-0 flex-col gap-0.5', className)}>
      <Input
        id={id}
        size="sm"
        mono
        value={shown}
        aria-label={label}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        aria-describedby={[describedBy, invalid ? errorId : undefined].filter(Boolean).join(' ') || undefined}
        onChange={event => {
          const text = event.target.value;
          setDraft(text);
          const next = parseJsonValue(text);
          if (next.ok) onChange(next.value);
        }}
        onBlur={() => {
          if (parsed?.ok) setDraft(null);
        }}
      />
      {invalid && (
        <span id={errorId} className="text-2xs text-error">
          {t('values.jsonInvalid')}
        </span>
      )}
    </span>
  );
}

function ViewToggle({
  label,
  view,
  onView,
  formDisabled
}: {
  label: string;
  view: ValuesView;
  onView: (view: ValuesView) => void;
  formDisabled?: boolean;
}) {
  const t = useT('run');
  return (
    <SegmentedControl
      size="sm"
      label={label}
      value={view}
      onValueChange={onView}
      options={[
        { value: 'form', label: t('values.view.form'), disabled: formDisabled },
        { value: 'json', label: t('values.view.json') }
      ]}
    />
  );
}

function JsonBox({
  label,
  value,
  onChange,
  invalid,
  className,
  describedBy
}: {
  label: string;
  value: string;
  onChange: (text: string) => void;
  invalid: boolean;
  className?: string;
  describedBy?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      aria-describedby={describedBy}
      className={cn(
        'overflow-hidden rounded-control border bg-tile',
        invalid ? 'border-error' : 'border-line',
        className ?? 'h-24'
      )}
    >
      <CodeEditor label={label} value={value} onChange={onChange} invalid={invalid} describedBy={describedBy} />
    </div>
  );
}

/** The heading of an editor of values: its label, the Form / JSON switch. */
function EditorHeader({
  id,
  label,
  info,
  children
}: {
  id: string;
  label: string;
  /** What the values are, behind an ⓘ next to the label. */
  info?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-1.5">
        <span id={id} className="text-xs font-medium text-fg-2">
          {label}
        </span>
        {info && <InfoTip label={label}>{info}</InfoTip>}
      </span>
      {children}
    </div>
  );
}

// ───────────── custom values ─────────────

/** "Other values": the custom values without a field, as a JSON object. */
function OtherValues({
  values,
  reads,
  onValues
}: {
  values: Values;
  reads: ChainRead[];
  onValues: (v: Values) => void;
}) {
  const t = useT('run');
  const noteId = useId();
  const others = otherValues(values, reads);
  const [draft, setDraft] = useState<string | null>(null);
  const parsed = draft === null ? null : valuesOfText(draft);
  const othersText = Object.keys(others).length ? JSON.stringify(others, null, 2) : '{}';
  const shown = draft !== null && (parsed === null || sameJson(parsed, others)) ? draft : othersText;
  const invalid = draft !== null && parsed === null;
  return (
    <div className="flex flex-col gap-1">
      <JsonBox
        label={t('values.others')}
        value={shown}
        invalid={invalid}
        describedBy={noteId}
        className="h-20"
        onChange={text => {
          setDraft(text);
          const next = valuesOfText(text);
          if (next) onValues(withOtherValues(values, reads, next));
        }}
      />
      <p id={noteId} className={cn('text-2xs', invalid ? 'text-error' : 'text-fg-3')}>
        {invalid ? t('values.others.invalid') : t('values.others.hint')}
      </p>
    </div>
  );
}

export function CustomValuesEditor({
  chainId,
  reads,
  text,
  onText,
  error,
  view,
  onView
}: {
  chainId: string;
  reads: ReturnType<typeof useChainReads>;
  text: string;
  onText: (text: string) => void;
  /** The JSON is not valid (said by the dialog). */
  error?: string;
  view: ValuesView;
  onView: (view: ValuesView) => void;
}) {
  const t = useT('run');
  const titleId = useId();
  const hintId = useId();
  const values = useMemo(() => valuesOfText(text), [text]);
  const list = reads.data?.reads ?? [];
  const set = (next: Values) => onText(textOfValues(next));
  const missing = values ? missingRequired(values, list) : [];
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-2">
      <EditorHeader id={titleId} label={t('dialog.values')} info={t('dialog.values.hint')}>
        <ViewToggle label={t('values.view.custom')} view={view} onView={onView} formDisabled={values === null} />
      </EditorHeader>
      {view === 'json' ? (
        <>
          <JsonBox
            label={t('dialog.values')}
            value={text}
            onChange={onText}
            invalid={Boolean(error)}
            describedBy={hintId}
          />
          {/* The hint is behind the ⓘ of the header; a screen reader still hears it with the editor. */}
          <p id={hintId} className={error ? 'text-2xs text-error' : 'sr-only'}>
            {error ?? t('dialog.values.hint')}
          </p>
        </>
      ) : values === null ? (
        <p className="text-2xs text-error">{t('values.fixJson')}</p>
      ) : (
        <>
          {reads.isPending ? (
            <div className="flex flex-col gap-1.5" role="status" aria-busy="true" aria-label={t('values.reading')}>
              <Skeleton className="h-7" />
              <Skeleton className="h-7" />
            </div>
          ) : reads.isError ? (
            <p role="alert" className="text-2xs text-error">
              {t('values.readsFailed', { error: errorMessage(reads.error) })}
            </p>
          ) : list.length === 0 ? (
            <p className="text-2xs text-fg-3">{t('values.noReads', { chain: chainId })}</p>
          ) : (
            <ul className="flex max-h-52 flex-col gap-1.5 overflow-auto pr-0.5" aria-label={t('values.fields')}>
              {list.map(read => (
                <ReadField
                  key={read.name}
                  chainId={chainId}
                  read={read}
                  value={values[read.name]}
                  onChange={value => set(withValue(values, read.name, value))}
                />
              ))}
            </ul>
          )}
          {reads.data?.errors?.length ? (
            <p className="text-2xs text-warning">{t('values.partial', { error: reads.data.errors[0] })}</p>
          ) : null}
          {missing.length > 0 && (
            <p className="text-2xs text-warning">
              {t('values.missingRequired', { count: missing.length, names: missing.join(', ') })}
            </p>
          )}
          <details className="group" open={Object.keys(otherValues(values, list)).length > 0 || undefined}>
            <summary className="cursor-pointer list-none text-2xs text-fg-3 hover:text-fg-2">
              {t('values.others')}
            </summary>
            <div className="mt-1.5">
              <OtherValues values={values} reads={list} onValues={set} />
            </div>
          </details>
          {reads.data && reads.data.engine.length > 0 && (
            <p className="text-2xs text-fg-3">
              {t('values.engine', {
                names: reads.data.engine.slice(0, 6).join(', ') + (reads.data.engine.length > 6 ? ', …' : ''),
                count: reads.data.engine.length
              })}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function ReadField({
  chainId,
  read,
  value,
  onChange
}: {
  chainId: string;
  read: ChainRead;
  value: unknown;
  onChange: (value: unknown) => void;
}) {
  const t = useT('run');
  const id = useId();
  const whereId = useId();
  // (the chain is the dialog's: where it is read starts at its process)
  const where = read.where.map(item => (item.startsWith(`${chainId} › `) ? item.slice(chainId.length + 3) : item));
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)] items-start gap-2">
      <span className="flex min-w-0 flex-col pt-1">
        <label htmlFor={id} className="truncate font-mono text-[11px] text-fg" title={read.name}>
          {read.name}
        </label>
        {/* (said to a screen reader by aria-required) */}
        {read.required && (
          <span aria-hidden="true" className="text-2xs text-fg-3">
            {t('values.required')}
          </span>
        )}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <ValueInput
          id={id}
          value={value}
          onChange={onChange}
          required={read.required}
          describedBy={where.length ? whereId : undefined}
        />
        {where.length > 0 && (
          <span id={whereId} className="truncate text-2xs text-fg-3" title={where.join('\n')}>
            {t('values.where', { where: where[0] })}
          </span>
        )}
      </span>
    </li>
  );
}

// ───────────── input values ─────────────

export function InputValuesEditor({
  fields,
  text,
  onText,
  error,
  hint,
  view,
  onView,
  label
}: {
  fields: string[];
  text: string;
  onText: (text: string) => void;
  error?: string;
  hint: string;
  view: ValuesView;
  onView: (view: ValuesView) => void;
  label: string;
}) {
  const t = useT('run');
  const titleId = useId();
  const hintId = useId();
  const elements = useMemo(() => elementsOfText(text), [text]);
  const set = (next: Values[]) => onText(textOfElements(next));
  const columns = elements ? columnsOf(fields, elements) : fields;
  const [newField, setNewField] = useState('');
  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-2">
      <EditorHeader id={titleId} label={label}>
        <ViewToggle label={t('values.view.inputs')} view={view} onView={onView} formDisabled={elements === null} />
      </EditorHeader>
      {view === 'json' ? (
        <JsonBox
          label={t('dialog.inputs')}
          describedBy={hintId}
          value={text}
          onChange={onText}
          invalid={Boolean(error)}
          className="h-20"
        />
      ) : elements === null ? (
        <p className="text-2xs text-error">{t('values.fixJson')}</p>
      ) : (
        <div className="flex flex-col gap-1.5">
          {elements.length === 0 ? (
            <p className="text-2xs text-fg-3">{t('inputs.none')}</p>
          ) : (
            <div className="max-h-52 overflow-auto rounded-control border border-line">
              <table className="w-full border-separate border-spacing-0 text-xs">
                <caption className="sr-only">{label}</caption>
                <thead>
                  <tr>
                    <th scope="col" className="px-2 py-1 text-left text-2xs font-medium text-fg-3">
                      #
                    </th>
                    {columns.map(column => (
                      <th
                        key={column}
                        scope="col"
                        className="px-2 py-1 text-left font-mono text-[11px] font-medium text-fg-2"
                      >
                        {column}
                      </th>
                    ))}
                    <th scope="col" className="w-8 px-1 py-1">
                      <span className="sr-only">{t('inputs.actions')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {elements.map((element, index) => (
                    <tr key={index}>
                      <td className="tabular px-2 py-1 text-2xs text-fg-3">{index + 1}</td>
                      {columns.map(column => (
                        <td key={column} className="px-1 py-1">
                          <ValueInput
                            value={element[column]}
                            label={t('inputs.cell', { field: column, index: index + 1 })}
                            onChange={value => set(withCell(elements, index, column, value))}
                          />
                        </td>
                      ))}
                      <td className="px-1 py-1">
                        <IconButton
                          size="sm"
                          icon={<X />}
                          label={t('inputs.remove', { index: index + 1 })}
                          onClick={() => set(elements.filter((_, at) => at !== index))}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              icon={<Plus />}
              onClick={() => set([...elements, Object.fromEntries(columns.map(column => [column, '']))])}
            >
              {t('inputs.add')}
            </Button>
            {fields.length === 0 && (
              <span className="flex items-center gap-1.5">
                <Input
                  size="sm"
                  mono
                  className="w-36"
                  value={newField}
                  aria-label={t('inputs.newField')}
                  placeholder={t('inputs.newField')}
                  onChange={event => setNewField(event.target.value)}
                />
                <Button
                  size="sm"
                  disabled={!newField.trim() || columns.includes(newField.trim()) || elements.length === 0}
                  onClick={() => {
                    const name = newField.trim();
                    set(elements.map(element => ({ ...element, [name]: '' })));
                    setNewField('');
                  }}
                >
                  {t('inputs.addField')}
                </Button>
              </span>
            )}
          </div>
        </div>
      )}
      <p id={hintId} className={cn('text-2xs', error ? 'text-error' : 'text-fg-3')}>
        {error ?? hint}
      </p>
    </section>
  );
}

// ───────────── saved sets ─────────────

/** The sets of values saved for a chain: load one, save the current values by name, delete one. */
export function ValueSets({
  chainId,
  current,
  onLoad
}: {
  chainId: string;
  /** The values that "Save" keeps (undefined when there are none, or they are not valid). */
  current: { customValues?: Values; inputValues?: Values[] } | null;
  onLoad: (set: ValueSet) => void;
}) {
  const t = useT('run');
  const common = useT('common');
  const client = useQueryClient();
  const nameId = useId();
  const noteId = useId();
  const key = ['value-sets', chainId];
  const sets = useQuery<ValueSetList>({
    queryKey: key,
    queryFn: ({ signal }) => api.valueSets(chainId, signal),
    retry: false
  });
  const [selected, setSelected] = useState('');
  const sectionRef = useRef<HTMLElement>(null);
  // The focus goes back to a control that stays when the one that had it goes (saved, deleted, cancelled).
  const focusLater = (target: 'save') =>
    requestAnimationFrame(() =>
      sectionRef.current?.querySelector<HTMLElement>(`[data-sets-focus="${target}"]:not(:disabled)`)?.focus()
    );
  const [naming, setNaming] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const list = sets.data?.sets ?? [];
  const chosen = list.find(set => set.name === selected);
  const nothing = !current || (!current.customValues && !current.inputValues?.length);

  const save = useMutation({
    mutationFn: (name: string) =>
      api.saveValueSet({
        chain: chainId,
        name,
        ...(current?.customValues ? { customValues: current.customValues } : {}),
        ...(current?.inputValues?.length ? { inputValues: current.inputValues } : {})
      }),
    onSuccess: (answer, name) => {
      client.setQueryData(key, answer);
      setSelected(name);
      setNaming(null);
      setError(null);
      focusLater('save');
      announce(t('sets.saved', { name }));
    },
    onError: err => setError(errorMessage(err))
  });
  const remove = useMutation({
    mutationFn: (name: string) => api.deleteValueSet(chainId, name),
    onSuccess: (answer, name) => {
      client.setQueryData(key, answer);
      setSelected('');
      setConfirming(false);
      setError(null);
      focusLater('save');
      announce(t('sets.deleted', { name }));
    },
    onError: err => setError(errorMessage(err))
  });

  const submitName = () => {
    const name = (naming ?? '').trim();
    if (!name || nothing) return;
    save.mutate(name);
  };

  return (
    <section ref={sectionRef} aria-label={t('sets.title')} aria-describedby={noteId} className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <Select
          size="sm"
          label={t('sets.pick')}
          placeholder={sets.isPending ? t('sets.loading') : list.length ? t('sets.pick') : t('sets.none')}
          disabled={list.length === 0}
          value={selected}
          className="w-56"
          options={list.map(set => ({ value: set.name, label: set.name }))}
          onValueChange={name => {
            setSelected(name);
            setConfirming(false);
            const set = list.find(item => item.name === name);
            if (set) {
              onLoad(set);
              announce(t('sets.loaded', { name }));
            }
          }}
        />
        {naming === null ? (
          <Button
            size="sm"
            icon={<Save />}
            disabled={nothing}
            data-sets-focus="save"
            onClick={() => {
              setNaming(selected);
              setError(null);
            }}
          >
            {t('sets.save')}
          </Button>
        ) : (
          <span className="flex items-center gap-1.5">
            <label htmlFor={nameId} className="sr-only">
              {t('sets.name')}
            </label>
            <Input
              id={nameId}
              size="sm"
              autoFocus
              className="w-44"
              maxLength={80}
              placeholder={t('sets.name')}
              value={naming}
              onChange={event => setNaming(event.target.value)}
              onKeyDown={event => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  submitName();
                }
                if (event.key === 'Escape') {
                  event.stopPropagation();
                  setNaming(null);
                  focusLater('save');
                }
              }}
            />
            <Button
              size="sm"
              variant="primary"
              loading={save.isPending}
              disabled={!naming.trim() || nothing}
              onClick={submitName}
            >
              {list.some(set => set.name === naming.trim()) ? t('sets.replace') : common('action.save')}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setNaming(null);
                focusLater('save');
              }}
            >
              {common('action.cancel')}
            </Button>
          </span>
        )}
        {chosen && naming === null && !confirming && (
          <IconButton
            size="sm"
            icon={<Trash2 />}
            label={t('sets.delete', { name: chosen.name })}
            data-sets-focus="delete"
            onClick={() => {
              setConfirming(true);
              requestAnimationFrame(() =>
                sectionRef.current?.querySelector<HTMLElement>('[data-sets-focus="confirm"]')?.focus()
              );
            }}
          />
        )}
        {chosen && confirming && (
          <span className="flex items-center gap-1.5 text-2xs text-fg-2">
            {t('sets.deleteConfirm', { name: chosen.name })}
            <Button
              size="sm"
              variant="danger"
              data-sets-focus="confirm"
              loading={remove.isPending}
              onClick={() => remove.mutate(chosen.name)}
            >
              {common('action.delete')}
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setConfirming(false);
                requestAnimationFrame(() =>
                  sectionRef.current?.querySelector<HTMLElement>('[data-sets-focus="delete"]')?.focus()
                );
              }}
            >
              {common('action.cancel')}
            </Button>
          </span>
        )}
        {naming === null && (
          <InfoTip label={t('sets.title')}>
            {t.rich('sets.note', { code: text => <code className="font-mono">{text}</code> })}
          </InfoTip>
        )}
      </div>
      {/* Where the values go, and that they may hold real data: said when saving, behind an ⓘ otherwise. */}
      <p id={noteId} className={naming === null ? 'sr-only' : 'flex items-start gap-1.5 text-2xs text-fg-3'}>
        <FolderLock className="mt-px size-3 shrink-0 text-fg-4" aria-hidden="true" />
        <span>{t.rich('sets.note', { code: text => <code className="font-mono">{text}</code> })}</span>
      </p>
      {(error || sets.isError) && (
        <p role="alert" className="text-2xs text-error">
          {error ?? errorMessage(sets.error)}
        </p>
      )}
    </section>
  );
}
