import { useId, useMemo, useState } from 'react';
import { CircleAlert, CopyPlus, KeyRound, PackagePlus, Pencil, Plus, Trash2 } from 'lucide-react';
import { isObject } from '../../../shared/jsonedit.ts';
import {
  addConfigDeclaration,
  configReferences,
  removeConfigDeclaration,
  renameConfigId,
  type ConfigKind,
  type ConfigUsage
} from '../../../shared/model/index.ts';
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  IconButton,
  Input,
  StatusDot,
  Tooltip,
  cn,
  toast
} from '../../ui/index.ts';
import { useDocuments } from '../../store/documents.ts';
import { useEnvNames } from '../expr/index.ts';
import { confirmProjectChange } from '../changes/index.ts';
import { Disclosure, Note, SECRET_KEY, SchemaForm } from '../forms/index.ts';
import { configHintsFor } from '../forms/hints/config/index.ts';
import { DeclareDialog, KIND_ICON } from '../modules/DeclareDialog.tsx';
import { ModuleIcon } from '../modules/ModuleIcon.tsx';
import {
  DECLARATION_ID,
  SECTION_OF_KIND,
  moduleOfType,
  officialPackageOf,
  shortModuleName,
  useConfig
} from './model.tsx';
import { SectionHeader } from './parts.tsx';
import { UsageList } from './UsageList.tsx';
import { ConnectionTest, canTestConnection } from './ConnectionTest.tsx';
import { sectionLabel } from './sections.ts';
import { modelField, useT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';
import { EnvStateBadge, EnvValueCell, envStateOf, useEnvStatus } from '../project/env.tsx';

/** The words of a kind: `usedAs` (where the plan names one) and the section's description, translated when read. */
const KIND_TEXT = {
  executor: { description: 'kind.executor.description', usedAs: 'kind.executor.usedAs' },
  notifier: { description: 'kind.notifier.description', usedAs: 'kind.notifier.usedAs' },
  trigger: { description: 'kind.trigger.description', usedAs: 'kind.trigger.usedAs' }
} as const satisfies Record<ConfigKind, { description: MessageKey<'config'>; usedAs: MessageKey<'config'> }>;

interface Declared {
  index: number;
  id: string;
  type: string;
  value: Record<string, unknown>;
  uses: ConfigUsage[];
}

/** Executors, notifiers or triggers of the config: the list, the selected one's form and its actions. */
export function DeclarationsSection({
  kind,
  item,
  onItem,
  onConfigPath
}: {
  kind: ConfigKind;
  /** The selected id. */
  item: string | undefined;
  onItem: (id: string | undefined) => void;
  onConfigPath: (path: string) => void;
}) {
  const t = useT('config');
  const model = useConfig();
  const { config, modules, editor, writable } = model;
  const section = SECTION_OF_KIND[kind];
  const raw = config[section];
  const project = editor.project;
  const declared = useMemo<Declared[]>(
    () =>
      (Array.isArray(raw) ? raw : []).flatMap((value, index) =>
        isObject(value)
          ? [
              {
                index,
                id: typeof value.id === 'string' ? value.id : '',
                type: typeof value.type === 'string' ? value.type : '',
                value,
                uses: typeof value.id === 'string' ? configReferences(project, kind, value.id) : []
              }
            ]
          : []
      ),
    [raw, project, kind]
  );
  const [adding, setAdding] = useState(false);
  const selected = declared.find(entry => entry.id === item) ?? declared[0];
  const text = KIND_TEXT[kind];
  const Icon = KIND_ICON[kind];

  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title={sectionLabel(section)}
        description={t(text.description)}
        actions={
          <Button icon={<Plus />} disabled={!writable} onClick={() => setAdding(true)}>
            {t('decl.add', { kind })}
          </Button>
        }
      />
      {raw !== undefined && !Array.isArray(raw) ? (
        <Note tone="warning">{t('decl.notList', { section })}</Note>
      ) : declared.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Icon />}
            title={t('decl.empty.title', { section })}
            description={t('decl.empty.description', { usedAs: t(text.usedAs) })}
            actions={
              <Button icon={<Plus />} disabled={!writable} onClick={() => setAdding(true)}>
                {t('decl.add', { kind })}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <ul className="flex flex-col p-1.5" aria-label={sectionLabel(section)}>
              {declared.map(entry => {
                const module = moduleOfType(modules, entry.type);
                const active = entry === selected;
                return (
                  <li key={`${entry.index}:${entry.id}`}>
                    <button
                      type="button"
                      aria-current={active || undefined}
                      onClick={() => onItem(entry.id)}
                      className={cn(
                        'flex w-full min-w-0 items-center gap-2.5 rounded-control px-2.5 py-2 text-left transition-colors',
                        active ? 'bg-tile-hover' : 'hover:bg-tile'
                      )}
                    >
                      <StatusDot
                        status={!module && modules.length ? 'error' : entry.uses.length ? 'end' : 'neutral'}
                        size="xs"
                        label={
                          !module && modules.length
                            ? t('decl.moduleNotInstalled')
                            : entry.uses.length
                              ? t('decl.used')
                              : t('decl.notUsed')
                        }
                      />
                      <ModuleIcon kind={kind} type={entry.type} id={entry.id} aria-hidden="true" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[12px] font-medium text-fg">
                          {entry.id || t('decl.noId')}
                        </span>
                        <span className="block truncate text-2xs text-fg-3">
                          {shortModuleName(entry.type) || t('decl.noType')}
                          {module ? ` · ${module.version}` : ''}
                        </span>
                      </span>
                      {!module && modules.length ? (
                        <Badge tone="error">{t('decl.notInstalled')}</Badge>
                      ) : (
                        <span className="tabular shrink-0 text-2xs text-fg-3">
                          {entry.uses.length ? t('usage.uses', { count: entry.uses.length }) : t('decl.unused')}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </Card>
          {selected && (
            <DeclarationDetail
              key={`${selected.index}:${selected.id}`}
              kind={kind}
              entry={selected}
              taken={declared.map(entry => entry.id)}
              onItem={onItem}
              onConfigPath={onConfigPath}
            />
          )}
        </div>
      )}
      <DeclareDialog open={adding} onOpenChange={setAdding} kind={kind} onDeclared={(_, id) => onItem(id)} />
    </div>
  );
}

function DeclarationDetail({
  kind,
  entry,
  taken,
  onItem,
  onConfigPath
}: {
  kind: ConfigKind;
  entry: Declared;
  taken: string[];
  onItem: (id: string | undefined) => void;
  onConfigPath: (path: string) => void;
}) {
  const t = useT('config');
  const common = useT('common');
  const { modules, editor, writable, set, doc, apply, fileId } = useConfig();
  const section = SECTION_OF_KIND[kind];
  const module = moduleOfType(modules, entry.type);
  const official = officialPackageOf(entry.type);
  const [renaming, setRenaming] = useState(false);
  const [blocked, setBlocked] = useState<ConfigUsage[] | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const literalSecrets = Object.entries(entry.value).filter(
    ([key, value]) => SECRET_KEY.test(key) && typeof value === 'string' && value !== '' && !value.includes('@')
  );

  const remove = () => {
    const result = removeConfigDeclaration(editor.project, kind, entry.id);
    if (!result.ok && result.reason === 'in-use' && result.uses) {
      setBlocked(result.uses);
      return;
    }
    const applied = apply(result, { label: t('decl.history.remove', { kind, id: entry.id }) });
    if (applied.ok) {
      onItem(undefined);
      toast({
        title: t('decl.removed', { id: entry.id }),
        description: t('decl.removedDescription'),
        action: { label: common('action.undo'), onClick: () => useDocuments.getState().undo() }
      });
    }
  };

  const duplicate = () => {
    let id = `${entry.id}_copy`;
    for (let n = 2; taken.includes(id); n++) id = `${entry.id}_copy_${n}`;
    const result = apply(addConfigDeclaration(doc(), kind, { ...entry.value, id }), {
      label: t('decl.history.duplicate', { kind, id: entry.id })
    });
    if (result.ok) onItem(id);
  };

  return (
    <Card className="min-w-0" data-field-path={`${section}[${entry.index}]`}>
      <header className="flex items-start gap-3 border-b border-line px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <ModuleIcon kind={kind} type={entry.type} id={entry.id} aria-hidden="true" />
            <h3 className="truncate font-mono text-[15px] font-semibold text-fg">{entry.id || t('decl.noId')}</h3>
            <Badge mono>{entry.type || t('decl.noType')}</Badge>
          </div>
          <p className="mt-1 truncate text-xs text-fg-3">
            {module
              ? `${module.name} ${module.version}`
              : modules.length
                ? t('decl.moduleNotInstalled')
                : t('decl.readingModules')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip content={t('decl.renameHint')}>
            <IconButton
              label={common('action.rename')}
              icon={<Pencil />}
              disabled={!writable}
              onClick={() => setRenaming(true)}
            />
          </Tooltip>
          <Tooltip content={common('action.duplicate')}>
            <IconButton
              label={common('action.duplicate')}
              icon={<CopyPlus />}
              disabled={!writable}
              onClick={duplicate}
            />
          </Tooltip>
          <Tooltip content={entry.uses.length ? t('decl.removeHint') : common('action.remove')}>
            <IconButton label={common('action.remove')} icon={<Trash2 />} disabled={!writable} onClick={remove} />
          </Tooltip>
        </div>
      </header>
      <div className="flex flex-col gap-4 px-4 py-4">
        {!module && modules.length > 0 && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-control border border-[color-mix(in_srgb,var(--rs-error)_30%,transparent)] bg-error-soft px-3 py-2.5"
          >
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" aria-hidden="true" />
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-medium text-fg">
                {t('decl.missing.title', { type: entry.type || t('decl.noTypeParens') })}
              </p>
              <p className="mt-0.5 text-fg-2">
                {t('decl.missing.refused')}{' '}
                {official ? t('decl.missing.addOfficial', { package: official }) : t('decl.missing.install')}
              </p>
            </div>
            {official && (
              <Button size="sm" icon={<PackagePlus />} asChild>
                <a href={`/modules?add=${encodeURIComponent(official)}`}>{t('decl.missing.addModule')}</a>
              </Button>
            )}
          </div>
        )}

        {kind === 'executor' && module && canTestConnection(entry.type) && (
          <ConnectionTest executorId={entry.id} type={entry.type} />
        )}

        <UsedBy uses={entry.uses} fileId={fileId} onConfigPath={onConfigPath} kind={kind} />

        {literalSecrets.map(([key]) => (
          <Note key={key} tone="warning">
            <span>
              {t.rich('decl.secret', { key, code: text => <span className="font-mono">{text}</span> })}{' '}
              <button
                type="button"
                className="font-medium underline underline-offset-2 disabled:opacity-40"
                disabled={!writable}
                onClick={() => setMoving(key)}
              >
                {t('decl.moveToEnv')}
              </button>
            </span>
          </Note>
        ))}

        <div className="flex flex-col gap-1">
          <h4 className="text-xs font-semibold text-fg">{t('decl.settings')}</h4>
          <p className="text-2xs text-fg-3">
            {!module?.schema.config
              ? t('decl.settings.noSchema')
              : settingsCount(module.schema.config, entry.value) === 0
                ? t('decl.settings.none', { module: module.name })
                : entry.id
                  ? t('decl.settings.fromSchema', { module: module.name, kind, id: entry.id })
                  : t('decl.settings.fromSchemaNoId', { module: module.name, kind })}
          </p>
        </div>
        <SchemaForm
          schema={module?.schema.config}
          hints={configHintsFor(entry.type)}
          value={entry.value}
          path={[section, entry.index]}
          omit={['id', 'type']}
          onSet={(path, value) => set(path, value)}
        />
      </div>
      <RenameDialog
        open={renaming}
        onOpenChange={setRenaming}
        kind={kind}
        id={entry.id}
        uses={entry.uses.length}
        onRenamed={onItem}
      />
      <InUseDialog
        uses={blocked}
        id={entry.id}
        kind={kind}
        fileId={fileId}
        onClose={() => setBlocked(null)}
        onConfigPath={onConfigPath}
      />
      <MoveToEnvDialog
        target={moving ? { owner: entry.id, key: moving, path: [section, entry.index, moving] } : null}
        onClose={() => setMoving(null)}
      />
    </Card>
  );
}

function UsedBy({
  uses,
  fileId,
  kind,
  onConfigPath
}: {
  uses: ConfigUsage[];
  fileId: string;
  kind: ConfigKind;
  onConfigPath: (path: string) => void;
}) {
  const t = useT('config');
  if (uses.length === 0)
    return <p className="text-xs text-fg-3">{t('decl.usedBy.none', { usedAs: t(KIND_TEXT[kind].usedAs) })}</p>;
  const chains = new Set(uses.map(use => use.chain).filter(Boolean));
  return (
    <Disclosure
      label={
        <span>
          {chains.size
            ? t('decl.usedBy.inChains', {
                count: chains.size,
                places: t('decl.usedBy.places', { count: uses.length })
              })
            : t('decl.usedBy.places', { count: uses.length })}
        </span>
      }
    >
      <UsageList uses={uses} configFile={fileId} onConfigPath={onConfigPath} />
    </Disclosure>
  );
}

function RenameDialog({
  open,
  onOpenChange,
  kind,
  id,
  uses,
  onRenamed
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: ConfigKind;
  id: string;
  uses: number;
  onRenamed: (id: string) => void;
}) {
  const t = useT('config');
  const common = useT('common');
  const fieldId = useId();
  const { editor } = useConfig();
  const [value, setValue] = useState(id);
  const [error, setError] = useState<string | null>(null);
  const next = value.trim();
  const submit = async () => {
    if (next === id) {
      onOpenChange(false);
      return;
    }
    if (!DECLARATION_ID.test(next)) {
      setError(t('name.invalidId'));
      return;
    }
    const result = renameConfigId(editor.project, kind, id, next);
    if (!result.ok) {
      setError(modelField(result, 'message'));
      return;
    }
    onOpenChange(false);
    const applied = await confirmProjectChange(result, {
      title: t('rename.confirmTitle', { id, next }),
      confirmLabel: common('action.rename')
    });
    if (applied) onRenamed(next);
  };
  return (
    <Dialog
      open={open}
      onOpenChange={value => {
        onOpenChange(value);
        if (value) {
          setValue(id);
          setError(null);
        }
      }}
      size="sm"
      icon={<Pencil />}
      title={t('rename.title', { id })}
      description={uses ? t('rename.places', { count: uses }) : t('rename.nothing')}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{common('action.cancel')}</Button>
          <Button variant="primary" disabled={!next} onClick={() => void submit()}>
            {common('action.continue')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="text-xs font-medium text-fg-2">
          {t('rename.newId')}
        </label>
        <Input
          id={fieldId}
          size="sm"
          mono
          autoFocus
          value={value}
          aria-invalid={Boolean(error)}
          aria-required="true"
          aria-describedby={error ? `${fieldId}-error` : undefined}
          onChange={event => {
            setValue(event.target.value);
            setError(null);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter') window.setTimeout(() => void submit(), 0);
          }}
        />
        {error && (
          <span id={`${fieldId}-error`} className="text-2xs text-error">
            {error}
          </span>
        )}
      </div>
    </Dialog>
  );
}

function InUseDialog({
  uses,
  id,
  kind,
  fileId,
  onClose,
  onConfigPath
}: {
  uses: ConfigUsage[] | null;
  id: string;
  kind: ConfigKind;
  fileId: string;
  onClose: () => void;
  onConfigPath: (path: string) => void;
}) {
  const t = useT('config');
  const common = useT('common');
  return (
    <Dialog
      open={uses !== null}
      onOpenChange={open => !open && onClose()}
      size="lg"
      tone="warning"
      icon={<CircleAlert />}
      title={t('inUse.title', { id })}
      description={t('inUse.description', { kind })}
      footer={<Button onClick={onClose}>{common('action.close')}</Button>}
    >
      {uses && (
        <UsageList
          uses={uses}
          configFile={fileId}
          onConfigPath={path => {
            onClose();
            onConfigPath(path);
          }}
        />
      )}
    </Dialog>
  );
}

/** How many settings a declaration can have: the schema's properties and the keys written, without id and type. */
function settingsCount(schema: Record<string, unknown>, value: Record<string, unknown>): number {
  const properties = isObject(schema.properties) ? Object.keys(schema.properties) : [];
  const branches = [schema.oneOf, schema.anyOf].flatMap(list => (Array.isArray(list) ? list : []));
  const more = branches.flatMap(branch =>
    isObject(branch) && isObject(branch.properties) ? Object.keys(branch.properties) : []
  );
  return new Set([...properties, ...more, ...Object.keys(value)].filter(key => key !== 'id' && key !== 'type')).size;
}

/** A suggested name of .env for a secret: `mysql_shop` + `password` → `MYSQL_SHOP_PASSWORD`. */
export function envNameFor(owner: string, key: string): string {
  return `${owner}_${key}`
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toUpperCase()
    .replace(/^(\d)/, '_$1');
}

/**
 * Moves a secret written in config.json to .env: the user types its value in a write-only field (written to the env
 * file at once, never shown again) or adds the line to .env, and the field becomes `@ENV(NAME)`.
 */
export function MoveToEnvDialog({
  target,
  onClose
}: {
  target: { owner: string; key: string; path: (string | number)[] } | null;
  onClose: () => void;
}) {
  const t = useT('config');
  const common = useT('common');
  const fieldId = useId();
  const { set } = useConfig();
  const envNames = useEnvNames();
  const env = useEnvStatus();
  const [name, setName] = useState('');
  const suggested = target ? envNameFor(target.owner, target.key) : '';
  const value = name || suggested;
  const valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(value);
  const known = envNames.includes(value);
  return (
    <Dialog
      open={target !== null}
      onOpenChange={open => {
        if (!open) {
          setName('');
          onClose();
        }
      }}
      size="md"
      icon={<KeyRound />}
      title={target ? t('moveEnv.title', { key: target.key }) : t('decl.moveToEnv')}
      description={t('moveEnv.description')}
      footer={
        <>
          <Button onClick={onClose}>{common('action.cancel')}</Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => {
              if (!target) return;
              set(target.path, `@ENV(${value})`, { label: t('moveEnv.title', { key: target.key }) });
              setName('');
              onClose();
            }}
          >
            {t('moveEnv.use', { name: value || 'NAME' })}
          </Button>
        </>
      }
    >
      <ol className="flex list-decimal flex-col gap-3 pl-4 text-xs text-fg-2">
        <li>
          <label htmlFor={fieldId} className="block">
            {t('moveEnv.variable')}
          </label>
          <Input
            id={fieldId}
            size="sm"
            mono
            className="mt-1.5"
            value={value}
            aria-invalid={!valid}
            aria-describedby={known ? `${fieldId}-known` : undefined}
            onChange={event => setName(event.target.value.trim())}
          />
          {known && (
            <p id={`${fieldId}-known`} className="mt-1 text-2xs text-fg-3">
              {t('moveEnv.known', { name: value })}
            </p>
          )}
        </li>
        <li>
          <p>
            {t.rich('moveEnv.step2', {
              name: value || 'NAME',
              code: text => <code className="font-mono text-fg">{text}</code>
            })}
          </p>
          {valid && env.data?.writable && (
            <div className="mt-1.5 flex items-center gap-2">
              <EnvStateBadge state={envStateOf(env.data, value)} />
              <EnvValueCell key={value} name={value} state={envStateOf(env.data, value)} file={env.data.file} />
            </div>
          )}
        </li>
        <li>
          <p>
            {t.rich('moveEnv.step3', {
              name: value || 'NAME',
              code: text => <code className="font-mono text-fg">{text}</code>
            })}
          </p>
        </li>
      </ol>
    </Dialog>
  );
}
