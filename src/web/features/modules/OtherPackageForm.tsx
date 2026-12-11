/**
 * A package outside the official list, before it is installed: the user gives its name (optionally with an exact
 * version or a tag), the server reads what the npm registry says of it, and the form shows it (version, who
 * publishes it, when, install scripts, whether it looks like a Runnerty module, names close to an official one).
 * Installing is only enabled once the user typed the package name as it is. The warning is there from the start.
 */
import type { ReactNode } from 'react';
import { useEffect, useRef, useState } from 'react';
import { PackageSearch, ShieldAlert, TerminalSquare } from 'lucide-react';
import type { PackageMetadata, RunnertySign } from '../../../shared/api.ts';
import type { ConfigKind } from '../../../shared/model/index.ts';
import { api } from '../../client/client.ts';
import { Button, Field, Input, KeyValue, Spinner, type KeyValueItem } from '../../ui/index.ts';
import { Note } from '../forms/index.ts';
import { fullDateTime, list as formatList } from '../../lib/format.ts';
import { useT } from '../../i18n/index.ts';

export interface OtherPackageState {
  /** What the user wrote. */
  spec: string;
  setSpec(spec: string): void;
  /** The spec whose metadata is shown (installing needs it to be the one written). */
  shownSpec?: string;
  metadata?: PackageMetadata;
  loading: boolean;
  error?: string;
  /** The name as the user typed it to confirm. */
  typed: string;
  setTyped(typed: string): void;
  lookUp(): Promise<void>;
}

/** The state of the form; cleared each time the dialog opens for a package (`active` turns true). */
export function useOtherPackage(active: boolean): OtherPackageState {
  const [spec, setSpecState] = useState('');
  const [shownSpec, setShownSpec] = useState<string | undefined>();
  const [metadata, setMetadata] = useState<PackageMetadata | undefined>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [typed, setTyped] = useState('');
  const asked = useRef(0);
  useEffect(() => {
    if (!active) return;
    asked.current++;
    setSpecState('');
    setShownSpec(undefined);
    setMetadata(undefined);
    setLoading(false);
    setError(undefined);
    setTyped('');
  }, [active]);
  return {
    spec,
    setSpec: next => {
      setSpecState(next);
      // What was shown is of another spec now: it must be read again.
      if (next.trim() !== shownSpec) {
        setMetadata(undefined);
        setShownSpec(undefined);
        setTyped('');
      }
    },
    shownSpec,
    metadata,
    loading,
    error,
    typed,
    setTyped,
    lookUp: async () => {
      const wanted = spec.trim();
      if (!wanted) return;
      const ticket = ++asked.current;
      setLoading(true);
      setError(undefined);
      setMetadata(undefined);
      setShownSpec(undefined);
      setTyped('');
      try {
        const found = await api.packageMetadata(wanted);
        if (ticket !== asked.current) return;
        setMetadata(found);
        setShownSpec(wanted);
      } catch (failure) {
        if (ticket === asked.current) setError((failure as Error).message);
      } finally {
        if (ticket === asked.current) setLoading(false);
      }
    }
  };
}

const SIGN = {
  keyword: 'other.sign.keyword',
  'module-core': 'other.sign.moduleCore',
  'peer-runnerty': 'other.sign.peerRunnerty',
  name: 'other.sign.name'
} as const satisfies Record<RunnertySign, string>;

export function OtherPackageForm({
  state,
  kind,
  disabled
}: {
  state: OtherPackageState;
  /** The kind of the picker it was asked from (null: the Modules page). */
  kind: ConfigKind | null;
  disabled?: boolean;
}) {
  const t = useT('modules');
  const { metadata } = state;
  const mono = (text: ReactNode) => <span className="font-mono">{text}</span>;
  const em = (text: ReactNode) => <span className="font-medium text-fg">{text}</span>;
  const none = <span className="text-fg-3">{t('other.meta.none')}</span>;
  const items: KeyValueItem[] = metadata
    ? [
        {
          key: 'version',
          label: t('other.meta.version'),
          value: metadata.version,
          mono: true,
          hint: metadata.tag ? t('other.meta.tag', { tag: metadata.tag }) : undefined
        },
        { key: 'license', label: t('other.meta.license'), value: metadata.license ?? none },
        { key: 'author', label: t('other.meta.author'), value: metadata.author ?? none },
        {
          key: 'maintainers',
          label: t('other.meta.maintainers'),
          value: metadata.maintainers.length ? formatList(metadata.maintainers) : none
        },
        { key: 'repository', label: t('other.meta.repository'), value: metadata.repository ?? none, mono: true },
        ...(metadata.homepage
          ? [{ key: 'homepage', label: t('other.meta.homepage'), value: metadata.homepage, mono: true }]
          : []),
        {
          key: 'published',
          label: t('other.meta.published'),
          value: metadata.publishedAt ? fullDateTime(metadata.publishedAt) : none
        },
        { key: 'registry', label: t('other.meta.registry'), value: metadata.registry, mono: true }
      ]
    : [];
  return (
    <div className="flex flex-col gap-4">
      <div
        role="note"
        className="flex items-start gap-2.5 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2.5"
      >
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden="true" />
        <div className="min-w-0 flex-1 leading-relaxed">
          <p className="font-medium text-fg">{t('other.warning.title')}</p>
          <p className="mt-0.5 text-fg-2">{t.rich('other.warning.body', { em, mono })}</p>
        </div>
      </div>
      <form
        className="flex items-end gap-2"
        onSubmit={event => {
          event.preventDefault();
          void state.lookUp();
        }}
      >
        <Field label={t('other.spec')} hint={t('other.specHelp')} className="min-w-0 flex-1">
          {ids => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              mono
              autoComplete="off"
              spellCheck={false}
              placeholder="@scope/executor-name"
              value={state.spec}
              disabled={disabled}
              onChange={event => state.setSpec(event.target.value)}
            />
          )}
        </Field>
        <Button
          type="submit"
          icon={<PackageSearch />}
          loading={state.loading}
          disabled={disabled || !state.spec.trim()}
          className="mb-[22px]"
        >
          {t('other.lookUp')}
        </Button>
      </form>
      {state.loading && (
        <p className="flex items-center gap-2 text-fg-3">
          <Spinner /> {t('other.lookingUp')}
        </p>
      )}
      {state.error && <Note tone="error">{state.error}</Note>}
      {metadata && (
        <section aria-label={t('other.meta.label', { name: metadata.name })} className="flex flex-col gap-2.5">
          <div>
            <p className="font-mono text-[12.5px] font-medium text-fg">
              {metadata.name}@{metadata.version}
            </p>
            {metadata.description && <p className="mt-0.5 text-fg-2">{metadata.description}</p>}
          </div>
          <KeyValue items={items} labelWidth="w-28" />
          {metadata.similar.length > 0 && (
            <Note tone="error">
              {t('other.similar', {
                count: metadata.similar.length,
                names: formatList(metadata.similar.map(item => item.name))
              })}
            </Note>
          )}
          {metadata.deprecated && <Note tone="warning">{t('other.deprecated', { message: metadata.deprecated })}</Note>}
          {metadata.installScripts.length > 0 ? (
            <Note tone="warning">
              <span>
                {t('other.scripts.title')}
                <span className="mt-1 flex flex-col gap-0.5">
                  {metadata.installScripts.map(script => (
                    <code key={script.name} className="font-mono text-fg">
                      {script.name}: {script.command}
                    </code>
                  ))}
                </span>
              </span>
            </Note>
          ) : (
            <Note>{t('other.scripts.none')}</Note>
          )}
          {metadata.runnerty.likely ? (
            <Note>
              {t('other.runnerty.likely', {
                signs: formatList(metadata.runnerty.signs.map(sign => t(SIGN[sign])))
              })}
            </Note>
          ) : (
            <Note tone="warning">{t('other.runnerty.unlikely')}</Note>
          )}
          {kind && metadata.kind !== 'unknown' && metadata.kind !== kind && (
            <Note tone="warning">{t('other.kindMismatch', { kind: metadata.kind, wanted: kind })}</Note>
          )}
          {metadata.installed && (
            <Note>{t('other.installedNow', { installed: metadata.installed, version: metadata.version })}</Note>
          )}
          <div className="flex flex-col gap-1.5">
            <span className="text-2xs font-medium text-fg-3">{t('add.command')}</span>
            <code className="flex items-center gap-2 rounded-control border border-line bg-tile px-3 py-2 font-mono text-[12px] text-fg">
              <TerminalSquare className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
              {metadata.command}
            </code>
          </div>
          <Field label={t('other.confirm', { name: metadata.name })} hint={t('other.confirmHelp')}>
            {ids => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                mono
                autoComplete="off"
                spellCheck={false}
                value={state.typed}
                disabled={disabled}
                onChange={event => state.setTyped(event.target.value)}
              />
            )}
          </Field>
        </section>
      )}
    </div>
  );
}
