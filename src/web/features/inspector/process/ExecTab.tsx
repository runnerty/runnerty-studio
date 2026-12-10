import { isObject } from '../../../../shared/jsonedit.ts';
import { useProject } from '../../../client/queries.ts';
import { Select } from '../../../ui/index.ts';
import { FieldFrame, JsonWidget, Note, SchemaForm, hintsFor, objectShape, useFormEnv } from '../../forms/index.ts';
import { schemaFromValue, useElement, useModuleOf } from '../model.ts';
import { Muted, Section } from '../parts.tsx';

/** The executor and the form of its module's params (with the Studio's hints). */
export function ExecTab() {
  const { editor, value, set } = useElement();
  const { disabled } = useFormEnv();
  const exec = value.exec;
  const execObject = isObject(exec) ? exec : undefined;
  const executorId = execObject && typeof execObject.id === 'string' ? execObject.id : undefined;
  const { type, module, params } = useModuleOf(editor, 'executors', executorId);
  const hints = hintsFor(type);
  const executors = editor.project.config.executors;
  const modules = useProject().data?.modules ?? [];
  const schemaOf = (id: string) => {
    const nextType = executors.find(executor => executor.id === id)?.type;
    return nextType ? modules.find(item => item.type === nextType)?.schema.params : undefined;
  };

  if (exec === undefined) {
    return (
      <Section title="Executor">
        <Muted>No exec: a for_each with rows runs its row processes instead.</Muted>
      </Section>
    );
  }
  if (!execObject) {
    return (
      <Section title="Executor">
        <Note tone="warning">exec is not an object: edit it as JSON.</Note>
        <JsonWidget value={exec} label="exec" onChange={next => set(['exec'], next)} />
      </Section>
    );
  }

  const options = executors.map(executor => ({
    value: executor.id,
    label: <span className="font-mono">{executor.id}</span>,
    hint: executor.type?.replace(/^@runnerty-executor-/, '') ?? undefined
  }));
  if (executorId && !executors.some(executor => executor.id === executorId))
    options.push({
      value: executorId,
      label: <span className="font-mono text-error">{executorId} (not in config)</span>,
      hint: undefined
    });

  return (
    <>
      <Section
        title="Executor"
        description={type ? `${hints?.title ?? type} · ${type}` : 'An executor declared in config.json.'}
      >
        <FieldFrame label="Executor" path={['exec', 'id']} required>
          {ids => (
            <Select
              id={ids.id}
              size="md"
              label="Executor"
              value={executorId}
              disabled={disabled}
              onValueChange={next => set(['exec'], switchExecutor(execObject, next, schemaOf(next)), 'Change executor')}
              options={options}
              className="w-full"
            />
          )}
        </FieldFrame>
        {type && !module && (
          <Note tone="warning">
            The module {type} is not installed in the project: the form shows the params as written.
          </Note>
        )}
      </Section>
      <Section title="Params" path="exec">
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

/** A new executor keeps the params that its schema also has (all of them when its schema is unknown). */
function switchExecutor(
  exec: Record<string, unknown>,
  id: string,
  schema: Record<string, unknown> | undefined
): Record<string, unknown> {
  if (!schema) return { ...exec, id };
  const shape = objectShape(schema);
  const next: Record<string, unknown> = { id };
  for (const [key, item] of Object.entries(exec)) if (key !== 'id' && key in shape.properties) next[key] = item;
  return next;
}
