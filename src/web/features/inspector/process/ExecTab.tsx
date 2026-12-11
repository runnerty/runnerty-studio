import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { Cog, Download, PackageCheck } from 'lucide-react';
import { isObject } from '../../../../shared/jsonedit.ts';
import { useProject } from '../../../client/queries.ts';
import { getT, useT } from '../../../i18n/index.ts';
import { Select, type SelectOption, type SelectOptionGroup } from '../../../ui/index.ts';
import { FieldFrame, JsonWidget, Note, SchemaForm, hintsFor, useFormEnv } from '../../forms/index.ts';
import { shortModuleName } from '../../config/model.tsx';
import { executorChoices, switchExecutor } from '../../modules/executor-use.ts';
import {
  declareInstalledExecutor,
  requestExecutorInstall,
  usePickerCatalog,
  wantExecutorCatalog
} from '../../modules/ExecutorInstallDialog.tsx';
import { schemaFromValue, useElement, useModuleOf } from '../model.ts';
import { Muted, Section } from '../parts.tsx';

/** Values of the options that are not a declared executor (`@` is not allowed in a declared id). */
const INSTALLED = '@installed:';
const OFFICIAL = '@official:';

function GroupLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="flex [&_svg]:size-3" aria-hidden="true">
        {icon}
      </span>
      {children}
    </>
  );
}

/**
 * The executor and the form of its module's params (with the Studio's hints). The executor is picked among those
 * declared in config.json, installed modules not declared yet (declared from their sample when picked) and official
 * executors not installed (installed after a confirmation, then declared).
 */
export function ExecTab() {
  const t = useT('inspector');
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const exec = value.exec;
  const execObject = isObject(exec) ? exec : undefined;
  const executorId = execObject && typeof execObject.id === 'string' ? execObject.id : undefined;
  const { type, module, params } = useModuleOf(editor, 'executors', executorId);
  const hints = hintsFor(type);
  const executors = editor.project.config.executors;
  const modules = useProject().data?.modules;
  const catalog = usePickerCatalog().data;
  const chainId = editor.chain.id;
  const processId = typeof value.id === 'string' && value.id ? value.id : null;
  // Installing or declaring needs a process to switch: the chain and the process must have an id.
  const canUse = Boolean(chainId && processId) && !disabled;
  const choices = useMemo(() => executorChoices(executors, modules ?? [], catalog), [executors, modules, catalog]);
  const schemaOf = (id: string) => {
    const nextType = executors.find(executor => executor.id === id)?.type;
    return nextType ? modules?.find(item => item.type === nextType)?.schema.params : undefined;
  };

  if (exec === undefined) {
    return (
      <Section title={t('exec.executor')}>
        <Muted>{t('exec.none')}</Muted>
      </Section>
    );
  }
  if (!execObject) {
    return (
      <Section title={t('exec.executor')}>
        <Note tone="warning">{t('exec.notObject')}</Note>
        <JsonWidget value={exec} label="exec" onChange={next => set(['exec'], next)} />
      </Section>
    );
  }

  const declared: SelectOption[] = executors.map(executor => ({
    value: executor.id,
    label: <span className="font-mono">{executor.id}</span>,
    hint: executor.type?.replace(/^@runnerty-executor-/, '') ?? undefined
  }));
  if (executorId && !executors.some(executor => executor.id === executorId))
    declared.push({
      value: executorId,
      label: <span className="font-mono text-error">{getT('common')('word.notInConfig', { id: executorId })}</span>,
      hint: undefined
    });
  const installed: SelectOption[] = canUse
    ? choices.installed.map(module => ({
        value: `${INSTALLED}${module.name}`,
        label: <span className="font-mono">{shortModuleName(module.name)}</span>,
        description: `${module.name} ${module.version}`,
        hint: t('exec.declareHint')
      }))
    : [];
  const official: SelectOption[] = canUse
    ? choices.official.map(module => ({
        value: `${OFFICIAL}${module.name}`,
        label: module.title,
        description: module.description,
        hint: t('exec.installHint')
      }))
    : [];
  // Grouped whenever the other groups can show: the official list may arrive while the list is open, and the option
  // that has the focus must not be mounted again.
  const options: (SelectOption | SelectOptionGroup)[] = !canUse
    ? declared
    : [
        { label: <GroupLabel icon={<Cog />}>{t('exec.group.declared')}</GroupLabel>, options: declared },
        { label: <GroupLabel icon={<PackageCheck />}>{t('exec.group.installed')}</GroupLabel>, options: installed },
        { label: <GroupLabel icon={<Download />}>{t('exec.group.official')}</GroupLabel>, options: official }
      ];

  const choose = (next: string, triggerId: string) => {
    if (next.startsWith(INSTALLED)) {
      const module = choices.installed.find(item => item.name === next.slice(INSTALLED.length));
      if (module && chainId && processId)
        declareInstalledExecutor(module, { kind: 'switch', chainId, processId }, modules ?? []);
      return;
    }
    if (next.startsWith(OFFICIAL)) {
      const module = choices.official.find(item => item.name === next.slice(OFFICIAL.length));
      if (module && chainId && processId)
        requestExecutorInstall(module, { kind: 'switch', chainId, processId }, () =>
          document.getElementById(triggerId)
        );
      return;
    }
    set(['exec'], switchExecutor(execObject, next, schemaOf(next)), t('exec.change'));
  };

  return (
    <>
      <Section title={t('exec.executor')} description={type ? `${hints?.title ?? type} · ${type}` : t('exec.declared')}>
        <FieldFrame label={t('exec.executor')} path={['exec', 'id']} required>
          {ids => (
            <Select
              id={ids.id}
              size="md"
              label={t('exec.executor')}
              value={executorId}
              disabled={disabled}
              onValueChange={next => choose(next, ids.id)}
              onOpenChange={open => open && canUse && wantExecutorCatalog()}
              options={options}
              className="w-full"
            />
          )}
        </FieldFrame>
        {type && !module && <Note tone="warning">{t('exec.notInstalled', { type })}</Note>}
      </Section>
      <Section title={t('exec.params')} path="exec">
        <SchemaForm
          schema={params ?? schemaFromValue(execObject, ['id'])}
          hints={hints}
          value={execObject}
          path={['exec']}
          omit={['id']}
          onSet={set}
        />
      </Section>
    </>
  );
}
