import { useEffect, useMemo, useState } from 'react';
import { Bell, Cog, PackagePlus, Zap } from 'lucide-react';
import type { ModuleInfo } from '../../../shared/api.ts';
import { isObject, parseDocument, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { addConfigDeclaration, type ConfigKind } from '../../../shared/model/index.ts';
import { Button, Dialog, EmptyState, Input, Select, toast } from '../../ui/index.ts';
import { useProject } from '../../client/queries.ts';
import { navigate, paths } from '../../app/router.ts';
import { useConfigEditor } from '../chain-editor/useChainEditor.ts';
import { FormEnvProvider, Note, SchemaForm } from '../forms/index.ts';
import { configHintsFor } from '../forms/hints/config/index.ts';
import { DECLARATION_ID, SECTION_OF_KIND, envNamesIn, setInValue, shortModuleName } from '../config/model.tsx';

export const KIND_ICON: Record<ConfigKind, typeof Cog> = { executor: Cog, notifier: Bell, trigger: Zap };

/** Ids declared in the config for a kind, from the editor's current text. */
function declaredIds(config: unknown, kind: ConfigKind): string[] {
  const list = isObject(config) ? config[SECTION_OF_KIND[kind]] : undefined;
  return (Array.isArray(list) ? list : [])
    .map(item => (isObject(item) ? item.id : undefined))
    .filter((id): id is string => typeof id === 'string');
}

/** A free id for a new declaration of a module: the sample's, else `<name>_default`, else `<name>_2`… */
export function suggestId(module: ModuleInfo, taken: string[]): string {
  const sampleId = module.sample?.[0]?.id;
  if (typeof sampleId === 'string' && DECLARATION_ID.test(sampleId) && !taken.includes(sampleId)) return sampleId;
  const base = shortModuleName(module.name).replace(/[^A-Za-z0-9]+/g, '_');
  if (!taken.includes(`${base}_default`)) return `${base}_default`;
  for (let n = 2; ; n++) if (!taken.includes(`${base}_${n}`)) return `${base}_${n}`;
}

/** The sample of a module without id and type: what a new declaration starts from. */
function sampleParams(module: ModuleInfo | undefined): Record<string, unknown> {
  const sample = module?.sample?.[0];
  if (!sample) return {};
  const { id: _id, type: _type, ...rest } = sample;
  return rest;
}

export interface DeclareDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Only modules of this kind (the Executors section); any kind when not given. */
  kind?: ConfigKind;
  /** The module to declare (its `type`); the user picks one when not given. */
  type?: string;
  onDeclared?: (kind: ConfigKind, id: string) => void;
  /** The toast after declaring offers to open it in the Config page (from other pages). */
  link?: boolean;
}

/**
 * Declares an installed module in config.json: pick the module, give the id the plan will use, fill its settings
 * (prefilled from the module's sample; secrets come as `@ENV(NAME)` suggestions). One undoable change of the
 * config (`addConfigDeclaration`), saved with the rest.
 */
export function DeclareDialog({ open, onOpenChange, kind, type, onDeclared, link }: DeclareDialogProps) {
  const project = useProject();
  const editor = useConfigEditor();
  const modules = useMemo(
    () =>
      (project.data?.modules ?? []).filter(
        module => module.kind !== 'unknown' && (kind === undefined || module.kind === kind)
      ),
    [project.data, kind]
  );
  const envNames = useMemo(() => (project.data?.env.names ?? []).map(entry => entry.name), [project.data]);
  const [moduleType, setModuleType] = useState<string | undefined>(type);
  const [id, setId] = useState('');
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const module = modules.find(item => item.type === moduleType);
  const moduleKind = module?.kind === 'unknown' ? undefined : module?.kind;
  const text = editor?.doc.text;
  const base = editor?.doc.path;
  const configValue = useMemo(
    () => (text === undefined || !base ? undefined : valueAt(parseDocument(text).value, base)),
    [text, base]
  );
  const taken = moduleKind ? declaredIds(configValue, moduleKind) : [];

  // A new module (or the dialog opened again): start from its sample and a free id.
  useEffect(() => {
    if (!open) return;
    setModuleType(current => type ?? current ?? (modules.length === 1 ? modules[0].type : undefined));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, type]);
  useEffect(() => {
    if (!open || !module || !moduleKind) return;
    setDraft(sampleParams(module));
    setId(suggestId(module, declaredIds(configValue, moduleKind)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, module?.type]);

  const idProblem = !id
    ? 'Give it an id: the plan names it in exec.id, notifications or triggers.'
    : !DECLARATION_ID.test(id)
      ? 'No spaces, quotes, "(", ")" or "@".'
      : taken.includes(id)
        ? `The config already declares the ${moduleKind} ${id}.`
        : null;
  const missingEnv = envNamesIn(draft).filter(name => !envNames.includes(name));
  const writable = Boolean(editor?.writable);

  const declare = () => {
    if (!editor || !module || !moduleKind || idProblem) return;
    const result = editor.apply(addConfigDeclaration(editor.doc, moduleKind, { id, type: module.type, ...draft }));
    if (!result.ok) return;
    const target = `/config#${SECTION_OF_KIND[moduleKind]}/${encodeURIComponent(id)}`;
    toast({
      tone: 'success',
      title: `Declared ${id}`,
      description: 'In config.json, unsaved: save to write it.',
      ...(link ? { action: { label: 'Open in Config', onClick: () => navigate(target) } } : {})
    });
    onOpenChange(false);
    onDeclared?.(moduleKind, id);
  };

  const Icon = moduleKind ? KIND_ICON[moduleKind] : PackagePlus;
  const kindWord = kind ?? 'module';
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      icon={<Icon />}
      title={module ? `Declare ${shortModuleName(module.name)}` : `Declare an ${kindWord}`}
      description={
        module
          ? `${module.name} ${module.version}: the settings every ${moduleKind} of this id uses. The plan can override them.`
          : 'Pick an installed module, give it an id, and fill in its settings.'
      }
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button variant="primary" disabled={!module || Boolean(idProblem) || !writable} onClick={declare}>
            Declare
          </Button>
        </>
      }
    >
      {modules.length === 0 ? (
        <EmptyState
          compact
          icon={<PackagePlus />}
          title={`No ${kind ?? 'Runnerty'} module installed`}
          description={
            <>
              Add one from the official list in <a href={paths.modules()}>Modules</a>: it is installed in the project,
              then declared here.
            </>
          }
        />
      ) : (
        <FormEnvProvider value={{ disabled: !writable, diagnostics: [] }}>
          <div className="flex flex-col gap-4">
            {!writable && <Note tone="warning">config.json cannot be changed now (read only, or not valid JSON).</Note>}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-2">Module</span>
                <Select
                  label="Module"
                  value={moduleType}
                  placeholder="Pick an installed module"
                  onValueChange={setModuleType}
                  options={modules.map(item => ({
                    value: item.type,
                    label: shortModuleName(item.name),
                    hint: `${item.kind} · ${item.version}`
                  }))}
                  className="w-full"
                />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-2">Id</span>
                <Input
                  size="sm"
                  mono
                  aria-invalid={Boolean(id && idProblem)}
                  value={id}
                  disabled={!module}
                  placeholder="mysql_main"
                  onChange={event => setId(event.target.value.trim())}
                  onKeyDown={event => {
                    if (event.key === 'Enter') declare();
                  }}
                />
                {module && idProblem && <span className="text-2xs text-warning">{idProblem}</span>}
              </label>
            </div>
            {module && (
              <>
                <p className="text-2xs text-fg-3">
                  {module.sample?.length
                    ? 'Prefilled from the sample of the module. Secrets come as @ENV(NAME): their values stay in .env.'
                    : 'The module has no sample: fill in what it needs.'}
                </p>
                {missingEnv.length > 0 && (
                  <Note tone="warning">
                    Not in .env yet: {missingEnv.join(', ')}. Add {missingEnv.length === 1 ? 'it' : 'them'} to .env
                    yourself (NAME=value); the Studio never writes .env.
                  </Note>
                )}
                <SchemaForm
                  schema={module.schema.config}
                  hints={configHintsFor(module.type)}
                  value={draft}
                  path={[]}
                  omit={['id', 'type']}
                  onSet={(path: JsonPath, value: unknown) =>
                    setDraft(current => (setInValue(current, path, value) as Record<string, unknown>) ?? {})
                  }
                />
              </>
            )}
          </div>
        </FormEnvProvider>
      )}
    </Dialog>
  );
}
