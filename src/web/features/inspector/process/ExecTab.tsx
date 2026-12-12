import { useMemo } from 'react';
import { isObject } from '../../../../shared/jsonedit.ts';
import { useProject } from '../../../client/queries.ts';
import { getT, useT } from '../../../i18n/index.ts';
import { Select, type SelectOption } from '../../../ui/index.ts';
import { FieldFrame, JsonWidget, Note, SchemaForm, hintsFor, useFormEnv } from '../../forms/index.ts';
import { switchModule, type ModuleTarget } from '../../modules/module-use.ts';
import { schemaFromValue, useElement, useModuleOf } from '../model.ts';
import { moduleLabel, useModulePicker } from '../module-picker.tsx';
import { Muted, Section } from '../parts.tsx';

/**
 * The executor and the form of its module's params (with the Studio's hints). The executor is picked among those
 * declared in config.json, installed modules not declared yet (declared from their sample when picked), official
 * executors not installed (installed after a confirmation, then declared) and a package outside the official list.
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
  const chainId = editor.chain.id;
  const processId = typeof value.id === 'string' && value.id ? value.id : null;
  // Installing or declaring needs a process to switch: the chain and the process must have an id.
  const target = useMemo<ModuleTarget | null>(
    () => (chainId && processId && !disabled ? { kind: 'switch', chainId, processId } : null),
    [chainId, processId, disabled]
  );
  const picker = useModulePicker('executor', executors, target);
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
    label: moduleLabel('executor', executor, <span className="font-mono">{executor.id}</span>),
    hint: executor.type?.replace(/^@runnerty-executor-/, '') ?? undefined
  }));
  if (executorId && !executors.some(executor => executor.id === executorId))
    declared.push({
      value: executorId,
      label: <span className="font-mono text-error">{getT('common')('word.notInConfig', { id: executorId })}</span>,
      hint: undefined
    });
  const options = picker.options(declared);

  const choose = (next: string, triggerId: string) => {
    if (picker.choose(next, triggerId)) return;
    set(['exec'], switchModule(execObject, next, schemaOf(next)), t('exec.change'));
  };

  return (
    <>
      <Section
        title={t('exec.executor')}
        actions={
          type ? (
            <span className="truncate font-mono text-2xs text-fg-3" title={hints?.title ?? type}>
              {type}
            </span>
          ) : undefined
        }
      >
        <FieldFrame label={t('exec.executor')} path={['exec', 'id']} required labelHidden>
          {ids => (
            <Select
              id={ids.id}
              size="md"
              label={t('exec.executor')}
              value={executorId}
              disabled={disabled}
              onValueChange={next => choose(next, ids.id)}
              onOpenChange={picker.opened}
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
