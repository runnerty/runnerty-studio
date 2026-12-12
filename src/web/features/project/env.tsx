/**
 * The env file, write only: its status (names and whether each has a value, never a value), a password field that
 * writes one value, and the list of a declaration's `@ENV` names to fill in. Used by the Environment page and by the
 * dialogs that declare a module (Config, Modules, the executor picker).
 *
 * A value travels once, from this field to the server, in the body of POST /api/env/value. It is never kept here
 * after that: the field empties as soon as the server answers, and the answer has only names.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, KeyRound, Pencil } from 'lucide-react';
import type {
  EnvChange,
  EnvExampleRequest,
  EnvFromExampleRequest,
  EnvGitignoreRequest,
  EnvStatus,
  EnvValueRequest
} from '../../../shared/api.ts';
import { errorMessage, request } from '../../client/client.ts';
import { keys, queryClient } from '../../client/queries.ts';
import { Badge, Button, Input, Skeleton, cn } from '../../ui/index.ts';
import { announce } from '../../ui/announce.tsx';
import { getT, useT } from '../../i18n/index.ts';

/** Under `project`: the `project` event (the env file, .env.example or .gitignore changed) refreshes it too. */
export const envKey = [...keys.project, 'env'] as const;

export const envApi = {
  status: (signal?: AbortSignal) => request<EnvStatus>('GET', '/api/env', undefined, signal),
  setValue: (body: EnvValueRequest) => request<EnvStatus>('POST', '/api/env/value', body),
  fromExample: (body: EnvFromExampleRequest) => request<EnvChange>('POST', '/api/env/from-example', body),
  example: (body: EnvExampleRequest) => request<EnvChange>('POST', '/api/env/example', body),
  gitignore: (body: EnvGitignoreRequest) => request<EnvChange>('POST', '/api/env/gitignore', body)
};

export function useEnvStatus() {
  return useQuery({ queryKey: envKey, queryFn: ({ signal }) => envApi.status(signal), staleTime: Infinity });
}

/** A new status from the server: shown at once, and the project's names read again (Overview, declare dialogs). */
export function envStatusChanged(status: EnvStatus): void {
  queryClient.setQueryData(envKey, status);
  void queryClient.invalidateQueries({ queryKey: keys.project, exact: true });
}

export type EnvState = 'set' | 'empty' | 'missing';

export function envStateOf(status: EnvStatus | undefined, name: string): EnvState {
  const entry = status?.names.find(item => item.name === name);
  return !entry ? 'missing' : entry.set ? 'set' : 'empty';
}

export function EnvStateBadge({ state }: { state: EnvState }) {
  const t = useT('project');
  if (state === 'set') return <Badge tone="success">{t('env.set')}</Badge>;
  if (state === 'empty') return <Badge tone="warning">{t('env.empty')}</Badge>;
  return <Badge tone="warning">{t('env.missing')}</Badge>;
}

/**
 * A password field and Save for one name. Saving writes the value to the env file at once; the field then empties
 * and `onSaved` runs (the row says "set"). Enter saves, Escape cancels (when `onCancel` is given).
 */
export function EnvValueField({
  name,
  file,
  autoFocus,
  onSaved,
  onCancel,
  note,
  className
}: {
  name: string;
  /** The env file, for the field's description. */
  file: string;
  /** Show what saving does (written at once, never shown again) under the field, not only to screen readers. */
  note?: boolean;
  autoFocus?: boolean;
  onSaved?: () => void;
  onCancel?: () => void;
  className?: string;
}) {
  const t = useT('project');
  const common = useT('common');
  const id = useId();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const status = await envApi.setValue({ name, value });
      setValue('');
      envStatusChanged(status);
      announce(getT('project')('env.saved', { name, file: status.file }));
      onSaved?.();
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <div className="flex items-center gap-1.5">
        <Input
          size="sm"
          mono
          type="password"
          // Not a login: no password manager, no autofill.
          autoComplete="off"
          data-1p-ignore=""
          data-lpignore="true"
          spellCheck={false}
          className="min-w-0 flex-1"
          aria-label={t('env.field.label', { name })}
          aria-describedby={`${id}-note`}
          aria-invalid={Boolean(error)}
          placeholder={t('env.field.placeholder')}
          value={value}
          autoFocus={autoFocus}
          disabled={busy}
          onChange={event => {
            setValue(event.target.value);
            setError(null);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              event.preventDefault();
              void save();
            } else if (event.key === 'Escape' && onCancel) {
              event.preventDefault();
              event.stopPropagation();
              onCancel();
            }
          }}
        />
        <Button size="sm" variant="primary" loading={busy} disabled={!value} onClick={() => void save()}>
          {t('env.field.save')}
        </Button>
        {onCancel && (
          <Button size="sm" variant="subtle" onClick={onCancel}>
            {common('action.cancel')}
          </Button>
        )}
      </div>
      <p
        id={`${id}-note`}
        className={cn('text-2xs', error ? 'text-error' : note ? 'text-fg-3' : 'sr-only')}
        role={error ? 'alert' : undefined}
      >
        {error ?? t('env.field.description', { file })}
      </p>
    </div>
  );
}

/**
 * The value of one name: its field while it has none (or while it is being changed), else "Change value". After a
 * save the focus goes to "Change value", which takes the field's place.
 */
export function EnvValueCell({
  name,
  state,
  file,
  autoFocus,
  explain
}: {
  name: string;
  state: EnvState;
  file: string;
  /** Focus the field when it shows first. */
  autoFocus?: boolean;
  /** Say what saving does under the field when a value is being changed. */
  explain?: boolean;
}) {
  const t = useT('project');
  const [editing, setEditing] = useState(false);
  const focusChange = useRef(false);
  const change = useRef<HTMLButtonElement>(null);
  const showField = editing || state !== 'set';
  useEffect(() => {
    if (!showField && focusChange.current) {
      focusChange.current = false;
      change.current?.focus();
    }
  }, [showField]);
  if (showField)
    return (
      <EnvValueField
        name={name}
        file={file}
        autoFocus={editing || autoFocus}
        note={explain && editing}
        onSaved={() => {
          focusChange.current = true;
          setEditing(false);
        }}
        onCancel={
          editing
            ? () => {
                focusChange.current = true;
                setEditing(false);
              }
            : undefined
        }
      />
    );
  return (
    <Button
      ref={change}
      size="sm"
      variant="subtle"
      icon={<Pencil />}
      aria-label={t('env.change.label', { name })}
      onClick={() => setEditing(true)}
    >
      {t('env.change')}
    </Button>
  );
}

/**
 * The `@ENV` names of a declaration that the env file does not set, each with its field: the last step of declaring
 * a module. `names` is fixed when the step opens, so a name stays (as "set") once filled in.
 */
export function EnvFill({
  names,
  autoFocus,
  className
}: {
  names: string[];
  /** Focus the first field (the step opened in place of what had the focus). */
  autoFocus?: boolean;
  className?: string;
}) {
  const t = useT('project');
  const status = useEnvStatus();
  const titleId = useId();
  if (!names.length) return null;
  if (status.isLoading) return <Skeleton className="h-16" />;
  const data = status.data;
  if (!data) return null;
  const pending = names.filter(name => envStateOf(data, name) !== 'set');
  return (
    <section
      aria-labelledby={titleId}
      className={cn('flex flex-col gap-2.5 rounded-control border border-line bg-tile px-3 py-2.5', className)}
    >
      <div className="flex items-start gap-2">
        <KeyRound className="mt-0.5 size-4 shrink-0 text-fg-3" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <h3 id={titleId} className="text-xs font-medium text-fg">
            {pending.length ? t('env.fill.title', { count: pending.length }) : t('env.fill.allSet')}
          </h3>
          <p className="mt-0.5 text-2xs leading-relaxed text-fg-3">
            {data.writable ? t('env.fill.description', { file: data.file }) : t('env.readOnly', { file: data.file })}
          </p>
        </div>
      </div>
      <ul className="flex flex-col gap-2">
        {names.map(name => {
          const state = envStateOf(data, name);
          return (
            <li key={name} className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] items-start gap-2">
              <span className="flex min-w-0 items-center gap-1.5 pt-1">
                {state === 'set' && <Check className="size-3.5 shrink-0 text-success" aria-hidden="true" />}
                <span className="truncate font-mono text-[11.5px] text-fg">{name}</span>
              </span>
              {data.writable ? (
                <EnvValueCell name={name} state={state} file={data.file} autoFocus={autoFocus && name === pending[0]} />
              ) : (
                <span className="pt-0.5">
                  <EnvStateBadge state={state} />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The names of `names` that the env file does not set (missing or empty). */
export function unsetEnvNames(status: EnvStatus | undefined, names: readonly string[]): string[] {
  return names.filter(name => envStateOf(status, name) !== 'set');
}

/** Reads the status once (outside React), for a decision right after a change. */
export async function fetchEnvStatus(): Promise<EnvStatus | undefined> {
  try {
    return await queryClient.fetchQuery({ queryKey: envKey, queryFn: ({ signal }) => envApi.status(signal) });
  } catch {
    return undefined;
  }
}
