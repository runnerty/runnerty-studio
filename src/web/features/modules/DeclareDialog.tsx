import type { ReactNode } from 'react';
import { useEffect, useMemo, useState } from 'react';
import { Bell, Cog, KeyRound, PackagePlus, Zap } from 'lucide-react';
import { isObject, parseDocument, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { addConfigDeclaration, type ConfigKind } from '../../../shared/model/index.ts';
import { Button, Dialog, EmptyState, Input, Select, toast } from '../../ui/index.ts';
import { useProject } from '../../client/queries.ts';
import { navigate, paths } from '../../app/router.ts';
import { useConfigEditor } from '../chain-editor/useChainEditor.ts';
import { FormEnvProvider, Note, SchemaForm } from '../forms/index.ts';
import { configHintsFor } from '../forms/hints/config/index.ts';
import { DECLARATION_ID, SECTION_OF_KIND, envNamesIn, setInValue, shortModuleName } from '../config/model.tsx';
import { sampleParams, suggestId } from './executor-use.ts';
import { useT } from '../../i18n/index.ts';
import { EnvFill, unsetEnvNames, useEnvStatus } from '../project/env.tsx';

export const KIND_ICON: Record<ConfigKind, typeof Cog> = { executor: Cog, notifier: Bell, trigger: Zap };

/** Ids declared in the config for a kind, from the editor's current text. */
function declaredIds(config: unknown, kind: ConfigKind): string[] {
  const list = isObject(config) ? config[SECTION_OF_KIND[kind]] : undefined;
  return (Array.isArray(list) ? list : [])
    .map(item => (isObject(item) ? item.id : undefined))
    .filter((id): id is string => typeof id === 'string');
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
 * config (`addConfigDeclaration`), saved with the rest. When the declaration reads `@ENV` names that the env file
 * does not set, a last step asks for their values (written to the env file at once, see `EnvFill`).
 */
export function DeclareDialog({ open, onOpenChange, kind, type, onDeclared, link }: DeclareDialogProps) {
  const t = useT('modules');
  const common = useT('common');
  const project = useProject();
  const editor = useConfigEditor();
  const modules = useMemo(
    () =>
      (project.data?.modules ?? []).filter(
        module => module.kind !== 'unknown' && (kind === undefined || module.kind === kind)
      ),
    [project.data, kind]
  );
  const env = useEnvStatus();
  const [moduleType, setModuleType] = useState<string | undefined>(type);
  /** The last step: the id declared and the names it reads that had no value then. */
  const [filling, setFilling] = useState<{ id: string; names: string[] } | null>(null);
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
    setFilling(null);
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
    ? t('declare.id.missing')
    : !DECLARATION_ID.test(id)
      ? t('declare.id.invalid')
      : taken.includes(id) && moduleKind
        ? t('declare.id.taken', { kind: moduleKind, id })
        : null;
  const missingEnv = unsetEnvNames(env.data, envNamesIn(draft));
  const writable = Boolean(editor?.writable);

  const declare = () => {
    if (!editor || !module || !moduleKind || idProblem) return;
    const result = editor.apply(addConfigDeclaration(editor.doc, moduleKind, { id, type: module.type, ...draft }));
    if (!result.ok) return;
    const target = `/config#${SECTION_OF_KIND[moduleKind]}/${encodeURIComponent(id)}`;
    toast({
      tone: 'success',
      title: t('declare.done', { id }),
      description: t('declare.done.description'),
      ...(link ? { action: { label: t('declare.openInConfig'), onClick: () => navigate(target) } } : {})
    });
    onDeclared?.(moduleKind, id);
    // The names it reads that have no value: their fields, in this dialog, before closing it.
    if (env.data?.writable && missingEnv.length) setFilling({ id, names: missingEnv });
    else onOpenChange(false);
  };

  if (filling)
    return (
      <Dialog
        open={open}
        onOpenChange={onOpenChange}
        size="lg"
        icon={<KeyRound />}
        title={t('declare.env.title', { id: filling.id })}
        description={t('declare.env.description', { id: filling.id })}
        footer={
          <Button variant="primary" onClick={() => onOpenChange(false)}>
            {t('declare.env.done')}
          </Button>
        }
      >
        <EnvFill names={filling.names} autoFocus />
      </Dialog>
    );

  const Icon = moduleKind ? KIND_ICON[moduleKind] : PackagePlus;
  const kindWord = kind ?? 'module';
  const linkTo = (text: ReactNode) => <a href={paths.modules()}>{text}</a>;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="lg"
      icon={<Icon />}
      title={
        module ? t('declare.title', { name: shortModuleName(module.name) }) : t(`declare.title.${kindWord}` as const)
      }
      description={
        module
          ? t('declare.description', { module: module.name, version: module.version, kind: moduleKind ?? '' })
          : t('declare.pick')
      }
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{common('action.cancel')}</Button>
          <Button variant="primary" disabled={!module || Boolean(idProblem) || !writable} onClick={declare}>
            {t('declare.button')}
          </Button>
        </>
      }
    >
      {modules.length === 0 ? (
        <EmptyState
          compact
          icon={<PackagePlus />}
          title={t(`declare.none.${kindWord}` as const)}
          description={t.rich('declare.none.description', { link: linkTo })}
        />
      ) : (
        <FormEnvProvider value={{ disabled: !writable, diagnostics: [] }}>
          <div className="flex flex-col gap-4">
            {!writable && <Note tone="warning">{t('declare.readOnly')}</Note>}
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-fg-2">{t('declare.module')}</span>
                <Select
                  label={t('declare.module')}
                  value={moduleType}
                  placeholder={t('declare.modulePlaceholder')}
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
                <span className="text-xs font-medium text-fg-2">{t('declare.id')}</span>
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
                  {module.sample?.length ? t('declare.prefilled') : t('declare.noSample')}
                </p>
                {missingEnv.length > 0 && (
                  <Note tone="warning">
                    {t('declare.missingEnv', { count: missingEnv.length, names: missingEnv.join(', ') })}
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
