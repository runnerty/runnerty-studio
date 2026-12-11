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

const KIND_TEXT: Record<ConfigKind, { title: string; description: string; plural: string; usedAs: string }> = {
  executor: {
    title: 'Executors',
    plural: 'executors',
    description: 'What runs the processes. A process names one in exec.id; the settings here are its defaults.',
    usedAs: 'exec.id of a process'
  },
  notifier: {
    title: 'Notifiers',
    plural: 'notifiers',
    description: 'Where notifications go. A notification names one in its id; the settings here are its defaults.',
    usedAs: 'the id of a notification'
  },
  trigger: {
    title: 'Triggers',
    plural: 'triggers',
    description: 'What starts chains: schedules, webhooks… A chain names one in triggers[].id.',
    usedAs: 'triggers[].id of a chain'
  }
};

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
        title={text.title}
        description={text.description}
        actions={
          <Button icon={<Plus />} disabled={!writable} onClick={() => setAdding(true)}>
            Add {kind}
          </Button>
        }
      />
      {raw !== undefined && !Array.isArray(raw) ? (
        <Note tone="warning">"{section}" is not a list: the engine refuses it. Fix it in the JSON view.</Note>
      ) : declared.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Icon />}
            title={`No ${text.plural} declared`}
            description={`The plan can only use what is declared here (${text.usedAs}).`}
            actions={
              <Button icon={<Plus />} disabled={!writable} onClick={() => setAdding(true)}>
                Add {kind}
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)]">
          <Card className="overflow-hidden">
            <ul className="flex flex-col p-1.5" aria-label={text.title}>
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
                          !module && modules.length ? 'Module not installed' : entry.uses.length ? 'Used' : 'Not used'
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[12px] font-medium text-fg">
                          {entry.id || '(no id)'}
                        </span>
                        <span className="block truncate text-2xs text-fg-3">
                          {shortModuleName(entry.type) || 'no type'}
                          {module ? ` · ${module.version}` : ''}
                        </span>
                      </span>
                      {!module && modules.length ? (
                        <Badge tone="error">not installed</Badge>
                      ) : (
                        <span className="tabular shrink-0 text-2xs text-fg-3">
                          {entry.uses.length
                            ? `${entry.uses.length} use${entry.uses.length === 1 ? '' : 's'}`
                            : 'unused'}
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
    const applied = apply(result, { label: `Remove ${kind} ${entry.id}` });
    if (applied.ok) {
      onItem(undefined);
      toast({
        title: `Removed ${entry.id}`,
        description: 'Unsaved: save to write config.json.',
        action: { label: 'Undo', onClick: () => useDocuments.getState().undo() }
      });
    }
  };

  const duplicate = () => {
    let id = `${entry.id}_copy`;
    for (let n = 2; taken.includes(id); n++) id = `${entry.id}_copy_${n}`;
    const result = apply(addConfigDeclaration(doc(), kind, { ...entry.value, id }), {
      label: `Duplicate ${kind} ${entry.id}`
    });
    if (result.ok) onItem(id);
  };

  return (
    <Card className="min-w-0" data-field-path={`${section}[${entry.index}]`}>
      <header className="flex items-start gap-3 border-b border-line px-4 py-3.5">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="truncate font-mono text-[15px] font-semibold text-fg">{entry.id || '(no id)'}</h3>
            <Badge mono>{entry.type || 'no type'}</Badge>
          </div>
          <p className="mt-1 truncate text-xs text-fg-3">
            {module
              ? `${module.name} ${module.version}`
              : modules.length
                ? 'Module not installed'
                : 'Reading the modules…'}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Tooltip content="Rename: also in every chain and test that uses it">
            <IconButton label="Rename" icon={<Pencil />} disabled={!writable} onClick={() => setRenaming(true)} />
          </Tooltip>
          <Tooltip content="Duplicate">
            <IconButton label="Duplicate" icon={<CopyPlus />} disabled={!writable} onClick={duplicate} />
          </Tooltip>
          <Tooltip content={entry.uses.length ? 'Remove: refused while chains use it' : 'Remove'}>
            <IconButton label="Remove" icon={<Trash2 />} disabled={!writable} onClick={remove} />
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
              <p className="font-medium text-fg">The module {entry.type || '(no type)'} is not installed</p>
              <p className="mt-0.5 text-fg-2">
                The engine refuses a config that declares a module it cannot load.{' '}
                {official ? `Add ${official} to the project.` : 'Install its package in the project with npm.'}
              </p>
            </div>
            {official && (
              <Button size="sm" icon={<PackagePlus />} asChild>
                <a href={`/modules?add=${encodeURIComponent(official)}`}>Add module</a>
              </Button>
            )}
          </div>
        )}

        <UsedBy uses={entry.uses} fileId={fileId} onConfigPath={onConfigPath} kind={kind} />

        {literalSecrets.map(([key]) => (
          <Note key={key} tone="warning">
            <span>
              <span className="font-mono">{key}</span> is written in config.json: anyone who reads the file reads it.{' '}
              <button
                type="button"
                className="font-medium underline underline-offset-2 disabled:opacity-40"
                disabled={!writable}
                onClick={() => setMoving(key)}
              >
                Move to .env
              </button>
            </span>
          </Note>
        ))}

        <div className="flex flex-col gap-1">
          <h4 className="text-xs font-semibold text-fg">Settings</h4>
          <p className="text-2xs text-fg-3">
            {!module?.schema.config
              ? 'No schema to build a form from: the settings are shown as JSON.'
              : settingsCount(module.schema.config, entry.value) === 0
                ? `${module.name} has no settings in config.json: declaring it is enough.`
                : `From the schema of ${module.name}. Every ${kind} that names ${entry.id || 'it'} gets them; the plan can override them.`}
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
  if (uses.length === 0)
    return (
      <p className="text-xs text-fg-3">Not used: no chain, default or test names it ({KIND_TEXT[kind].usedAs}).</p>
    );
  const chains = new Set(uses.map(use => use.chain).filter(Boolean));
  return (
    <Disclosure
      label={
        <span>
          Used by {uses.length} {uses.length === 1 ? 'place' : 'places'}
          {chains.size ? ` in ${chains.size} chain${chains.size === 1 ? '' : 's'}` : ''}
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
      setError('No spaces, quotes, "(", ")" or "@".');
      return;
    }
    const result = renameConfigId(editor.project, kind, id, next);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    onOpenChange(false);
    const applied = await confirmProjectChange(result, { title: `Rename ${id} to ${next}`, confirmLabel: 'Rename' });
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
      title={`Rename ${id}`}
      description={
        uses
          ? `The ${uses} place${uses === 1 ? '' : 's'} that name it change too: you see every change before it is applied.`
          : 'Nothing names it yet.'
      }
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" disabled={!next} onClick={() => void submit()}>
            Continue
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-1.5">
        <label htmlFor={fieldId} className="text-xs font-medium text-fg-2">
          New id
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
  return (
    <Dialog
      open={uses !== null}
      onOpenChange={open => !open && onClose()}
      size="lg"
      tone="warning"
      icon={<CircleAlert />}
      title={`${id} is in use`}
      description={`It cannot be removed while something names it: change these to another ${kind} first, or rename it.`}
      footer={<Button onClick={onClose}>Close</Button>}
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
 * Moves a secret written in config.json to .env: the user adds the line to .env (the Studio never writes .env,
 * and never shows the value here), the field becomes `@ENV(NAME)`.
 */
export function MoveToEnvDialog({
  target,
  onClose
}: {
  target: { owner: string; key: string; path: (string | number)[] } | null;
  onClose: () => void;
}) {
  const fieldId = useId();
  const { set } = useConfig();
  const envNames = useEnvNames();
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
      title={target ? `Move ${target.key} to .env` : 'Move to .env'}
      description="The value leaves config.json; the engine reads it from .env when it starts."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button
            variant="primary"
            disabled={!valid}
            onClick={() => {
              if (!target) return;
              set(target.path, `@ENV(${value})`, { label: `Move ${target.key} to .env` });
              setName('');
              onClose();
            }}
          >
            Use @ENV({value || 'NAME'})
          </Button>
        </>
      }
    >
      <ol className="flex list-decimal flex-col gap-3 pl-4 text-xs text-fg-2">
        <li>
          <label htmlFor={fieldId} className="block">
            Name of the variable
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
              {value} is already in .env.
            </p>
          )}
        </li>
        <li>
          <p>
            Add a line <code className="font-mono text-fg">{value || 'NAME'}=…</code> with the value to .env yourself:
            the Studio never writes .env and never shows its values. Keep .env out of version control.
          </p>
        </li>
        <li>
          <p>
            Here the field becomes <code className="font-mono text-fg">@ENV({value || 'NAME'})</code>; the value is gone
            from config.json when you save. If config.json was ever committed with it, change the secret too.
          </p>
        </li>
      </ol>
    </Dialog>
  );
}
