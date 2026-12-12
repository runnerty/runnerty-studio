import { isObject, pathToString } from '../../../shared/jsonedit.ts';
import { editForEach, type ForEachChange, type GraphNode } from '../../../shared/model/index.ts';
import { getT, useT } from '../../i18n/index.ts';

import { SegmentedControl } from '../../ui/index.ts';
import { FieldFrame, JsonWidget, KeyValueWidget, Note, NumberWidget, PlainInput, useFormEnv } from '../forms/index.ts';
import { ProcessSelect } from './conditions/ConditionBuilder.tsx';
import { useElement } from './model.ts';
import { Muted, Section } from './parts.tsx';

const ON_ERROR = {
  abort: 'forEach.onError.abort',
  continue: 'forEach.onError.continue',
  ignore: 'forEach.onError.ignore'
} as const;

/** The header of a for_each (`from`, `item_key`, `max_parallel`, `on_error`, `alias`) through `editForEach`. */
export function ForEachSection({ nodeKey, nodes }: { nodeKey: string; nodes: GraphNode[] }) {
  const t = useT('inspector');
  const { editor, base, value, set } = useElement();
  const { disabled } = useFormEnv();
  const forEach = value.for_each;
  if (!isObject(forEach)) {
    return (
      <Section title={t('forEach.title')} path="for_each">
        <Note tone="warning">{t('forEach.notObject')}</Note>
        <JsonWidget value={forEach} label="for_each" onChange={next => set(['for_each'], next)} />
      </Section>
    );
  }
  const change = (key: keyof ForEachChange, next: ForEachChange[keyof ForEachChange]) =>
    editor.apply(editForEach(editor.doc, nodeKey, { [key]: next } as ForEachChange), {
      label: t('undo.edit', { name: `for_each.${key}` }),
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
      title={t('forEach.title')}
      path="for_each"
      description={t.rich('forEach.description', {
        from: from || t('forEach.itsFrom'),
        code: text => <code className="font-mono text-fg-2">{text}</code>
      })}
    >
      <FieldFrame label={t('forEach.from')} path={['for_each', 'from']} required missing={!from}>
        {() => (
          <ProcessSelect
            label={t('forEach.from')}
            value={from}
            processes={sources}
            onChange={next => change('from', next)}
          />
        )}
      </FieldFrame>
      <div className="grid grid-cols-2 gap-3">
        <FieldFrame label={t('forEach.itemKey')} path={['for_each', 'item_key']} help={t('forEach.itemKeyHelp')}>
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
        <FieldFrame label={t('forEach.parallel')} path={['for_each', 'max_parallel']} help={t('forEach.parallelHelp')}>
          {ids => (
            <NumberWidget
              id={ids.id}
              describedBy={ids.describedBy}
              label={t('forEach.parallel')}
              value={forEach.max_parallel}
              integer
              placeholder="1"
              fx={false}
              onChange={next => change('max_parallel', typeof next === 'number' ? next : null)}
            />
          )}
        </FieldFrame>
      </div>
      <FieldFrame
        label={t('forEach.onError')}
        path={['for_each', 'on_error']}
        help={
          <>
            {(['abort', 'continue', 'ignore'] as const).map(item => (
              <span key={item} className="block not-first:mt-1">
                <span className="font-mono text-fg">{item}</span>: {t(ON_ERROR[item])}
              </span>
            ))}
          </>
        }
      >
        {() => (
          <div className="flex flex-col gap-1.5">
            <SegmentedControl
              label={t('forEach.onError')}
              size="sm"
              fill
              value={onError ?? ''}
              onValueChange={next => change('on_error', next as ForEachChange['on_error'])}
              options={['abort', 'continue', 'ignore'].map(item => ({ value: item, label: item, disabled }))}
            />
            {onError === undefined && (
              <Muted>
                {getT('common')('word.byDefault')}: <span className="font-mono">abort</span>
              </Muted>
            )}
            {onError !== undefined && !Object.hasOwn(ON_ERROR, onError) && (
              <Muted>{t('forEach.onError.unknown', { value: onError })}</Muted>
            )}
          </div>
        )}
      </FieldFrame>
      <FieldFrame label={t('forEach.aliases')} path={['for_each', 'alias']} deep help={t('forEach.aliasesHelp')}>
        {() => (
          <KeyValueWidget
            value={alias}
            onSet={(key, next) => change('alias', { ...(alias ?? {}), [key]: next })}
            onReplace={next => change('alias', next ?? null)}
            keyLabel={t('forEach.valueName')}
            valueLabel={t('forEach.rowField')}
            addLabel={t('forEach.addAlias')}
            newKey="VALUE_NAME"
          />
        )}
      </FieldFrame>
    </Section>
  );
}
