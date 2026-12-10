import { isObject, pathToString } from '../../../shared/jsonedit.ts';
import { editForEach, type ForEachChange, type GraphNode } from '../../../shared/model/index.ts';
import { SegmentedControl } from '../../ui/index.ts';
import { FieldFrame, JsonWidget, KeyValueWidget, Note, NumberWidget, PlainInput, useFormEnv } from '../forms/index.ts';
import { ProcessSelect } from './conditions/ConditionBuilder.tsx';
import { useElement } from './model.ts';
import { Muted, Section } from './parts.tsx';

const ON_ERROR: Record<string, string> = {
  abort: 'A failed row stops the rest from starting; the chain fails (the default).',
  continue: 'Every row runs; the chain fails at the end if a row failed.',
  ignore: 'Every row runs; the chain goes on as if all ended well.'
};

/** The header of a for_each (`from`, `item_key`, `max_parallel`, `on_error`, `alias`) through `editForEach`. */
export function ForEachSection({ nodeKey, nodes }: { nodeKey: string; nodes: GraphNode[] }) {
  const { editor, base, value, set } = useElement();
  const { disabled } = useFormEnv();
  const forEach = value.for_each;
  if (!isObject(forEach)) {
    return (
      <Section title="For each row" path="for_each">
        <Note tone="warning">for_each is not an object: edit it as JSON.</Note>
        <JsonWidget value={forEach} label="for_each" onChange={next => set(['for_each'], next)} />
      </Section>
    );
  }
  const change = (key: keyof ForEachChange, next: ForEachChange[keyof ForEachChange]) =>
    editor.apply(editForEach(editor.doc, nodeKey, { [key]: next } as ForEachChange), {
      label: `Edit for_each.${key}`,
      coalesceKey: `field:${editor.file.id}:${pathToString([...editor.doc.path, ...base, 'for_each', key])}`
    });
  // `from`: a plain process of the main chain (not a for_each, not itself).
  const sources = nodes
    .filter(node => node.kind === 'process' && !node.parent && !node.perRow && node.key !== nodeKey)
    .map(node => (node.kind === 'process' ? node.id : ''))
    .filter(Boolean);
  const from = typeof forEach.from === 'string' ? forEach.from : '';
  const onError = typeof forEach.on_error === 'string' ? forEach.on_error : undefined;
  const alias = isObject(forEach.alias) ? forEach.alias : undefined;
  return (
    <Section
      title="For each row"
      path="for_each"
      description={
        <>
          Runs once per row of the data output of {from || 'its from process'}. Read a field with{' '}
          <code className="font-mono text-fg-2">@ITEM(field)</code>.
        </>
      }
    >
      <FieldFrame label="Rows from" path={['for_each', 'from']} required missing={!from}>
        {() => (
          <ProcessSelect label="Rows from" value={from} processes={sources} onChange={next => change('from', next)} />
        )}
      </FieldFrame>
      <div className="grid grid-cols-2 gap-3">
        <FieldFrame label="Item key" path={['for_each', 'item_key']} help="Field that names a row in logs.">
          {ids => (
            <PlainInput
              id={ids.id}
              describedBy={ids.describedBy}
              value={typeof forEach.item_key === 'string' ? forEach.item_key : undefined}
              placeholder="id"
              onChange={next => change('item_key', next ?? null)}
            />
          )}
        </FieldFrame>
        <FieldFrame label="Rows at once" path={['for_each', 'max_parallel']} help="Empty: one after another.">
          {ids => (
            <NumberWidget
              id={ids.id}
              describedBy={ids.describedBy}
              label="Rows at once"
              value={forEach.max_parallel}
              integer
              placeholder="1"
              fx={false}
              onChange={next => change('max_parallel', typeof next === 'number' ? next : null)}
            />
          )}
        </FieldFrame>
      </div>
      <FieldFrame label="If a row fails" path={['for_each', 'on_error']}>
        {() => (
          <div className="flex flex-col gap-1.5">
            <SegmentedControl
              label="If a row fails"
              size="sm"
              fill
              value={onError ?? ''}
              onValueChange={next => change('on_error', next as ForEachChange['on_error'])}
              options={['abort', 'continue', 'ignore'].map(item => ({ value: item, label: item, disabled }))}
            />
            <Muted>
              {onError === undefined && <span className="text-fg-4">Default · </span>}
              {ON_ERROR[onError ?? 'abort'] ?? `"${String(onError)}" is not a value the engine reads.`}
            </Muted>
          </div>
        )}
      </FieldFrame>
      <FieldFrame
        label="Aliases"
        path={['for_each', 'alias']}
        deep
        help={<>A value name for a row field, also readable as @GV(NAME).</>}
      >
        {() => (
          <KeyValueWidget
            value={alias}
            onSet={(key, next) => change('alias', { ...(alias ?? {}), [key]: next })}
            onReplace={next => change('alias', next ?? null)}
            keyLabel="Value name"
            valueLabel="Row field"
            addLabel="Add alias"
            newKey="VALUE_NAME"
            empty="No aliases."
          />
        )}
      </FieldFrame>
    </Section>
  );
}
