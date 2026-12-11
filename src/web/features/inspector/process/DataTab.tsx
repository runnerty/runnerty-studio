import { X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../../shared/jsonedit.ts';
import { useT } from '../../../i18n/index.ts';
import { IconButton, Input, Switch } from '../../../ui/index.ts';
import {
  AddButton,
  FieldFrame,
  JsonWidget,
  KeyValueWidget,
  ListWidget,
  PlainInput,
  TextWidget,
  useFormEnv
} from '../../forms/index.ts';
import { ExpressionField } from '../../expr/index.ts';
import { useElement } from '../model.ts';
import { Muted, Section } from '../parts.tsx';
import { ConditionField } from './FlowTab.tsx';

/** outputs, files, output_share, output (log files), output_iterable, output_order, output_filter. */
export function DataTab({ processId, onEditJson }: { processId: string; onEditJson: (path: JsonPath) => void }) {
  const t = useT('inspector');
  const { value, set } = useElement();
  const outputs = value.outputs;
  return (
    <>
      <Section
        title={t('outputs.title')}
        path="outputs"
        description={t.rich('outputs.description', {
          id: processId || 'ID',
          code: text => <code className="font-mono text-fg-2">{text}</code>
        })}
      >
        <FieldFrame label={t('outputs.title')} path={['outputs']} deep labelHidden>
          {() =>
            outputs === undefined || isObject(outputs) ? (
              <KeyValueWidget
                value={outputs as Record<string, unknown> | undefined}
                onSet={(key, next) => set(['outputs', key], next)}
                onReplace={next => set(['outputs'], next, t('undo.edit', { name: 'outputs' }))}
                keyLabel={t('field.name')}
                valueLabel={t('field.expression')}
                addLabel={t('outputs.add')}
                newKey="name"
                empty={t('outputs.none')}
              />
            ) : (
              <JsonWidget value={outputs} label={t('outputs.title')} onChange={next => set(['outputs'], next)} />
            )
          }
        </FieldFrame>
      </Section>
      <FilesSection processId={processId} />
      <OutputShareSection />
      <LogFilesSection />
      <Section title={t('rows.title')} path="output_iterable">
        <FieldFrame label={t('outputIterable.label')} path={['output_iterable']} help={t('outputIterable.help')}>
          {ids => (
            <PlainInput
              id={ids.id}
              describedBy={ids.describedBy}
              value={typeof value.output_iterable === 'string' ? value.output_iterable : undefined}
              placeholder="PROCESS_EXEC_DATA_OUTPUT"
              onChange={next => set(['output_iterable'], next)}
            />
          )}
        </FieldFrame>
        <FieldFrame label={t('outputOrder.label')} path={['output_order']} deep help={t('outputOrder.help')}>
          {() =>
            value.output_order === undefined || Array.isArray(value.output_order) ? (
              <ListWidget
                value={value.output_order as unknown[] | undefined}
                onSetItem={(index, next) => set(['output_order', index], next)}
                onReplace={next => set(['output_order'], next)}
                itemLabel={index => t('outputOrder.item', { number: index + 1 })}
                addLabel={t('outputOrder.add')}
              />
            ) : (
              <JsonWidget
                value={value.output_order}
                label={t('outputOrder.label')}
                onChange={next => set(['output_order'], next)}
              />
            )
          }
        </FieldFrame>
        <ConditionField
          name="output_filter"
          label={t('outputFilter.label')}
          help={t('outputFilter.help')}
          onEditJson={onEditJson}
        />
      </Section>
    </>
  );
}

function FilesSection({ processId }: { processId: string }) {
  const t = useT('inspector');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const files = value.files;
  if (files !== undefined && !isObject(files))
    return (
      <Section title={t('files.title')} path="files">
        <JsonWidget value={files} label={t('files.title')} onChange={next => set(['files'], next)} />
      </Section>
    );
  const entries = Object.entries(files ?? {});
  const keys = entries.map(([key]) => key);
  const replace = (next: [string, unknown][]) =>
    set(['files'], next.length ? Object.fromEntries(next) : undefined, t('undo.edit', { name: 'files' }));
  return (
    <Section
      title={t('files.title')}
      path="files"
      description={t.rich('files.description', {
        id: processId || 'ID',
        code: text => <code className="font-mono text-fg-2">{text}</code>
      })}
    >
      {entries.length === 0 && <Muted>{t('files.none')}</Muted>}
      {entries.map(([key, item]) => {
        const name =
          typeof item === 'string' ? item : isObject(item) && typeof item.name === 'string' ? item.name : undefined;
        const optional = isObject(item) && item.optional === true;
        const odd = !(
          typeof item === 'string' ||
          (isObject(item) && (typeof item.name === 'string' || item.name === undefined))
        );
        return (
          <div
            key={key}
            data-field-path={`files.${key}`}
            className="flex flex-col gap-1.5 rounded-control border border-line p-2"
          >
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                mono
                aria-label={t('files.key', { key })}
                defaultValue={key}
                disabled={disabled}
                className="w-28 shrink-0"
                onBlur={event => {
                  const next = event.target.value.trim();
                  if (next && next !== key && !keys.includes(next) && /^[\w-]+$/.test(next))
                    replace(entries.map(([other, data]) => [other === key ? next : other, data]));
                  else event.target.value = key;
                }}
              />
              <span className="min-w-0 flex-1 truncate text-2xs text-fg-3">{t('files.keyHint')}</span>
              <IconButton
                size="sm"
                label={t('files.remove', { key })}
                icon={<X />}
                disabled={disabled}
                className="size-6 text-fg-3"
                onClick={() => replace(entries.filter(([other]) => other !== key))}
              />
            </div>
            {odd ? (
              <JsonWidget value={item} label={t('files.item', { key })} onChange={next => set(['files', key], next)} />
            ) : (
              <>
                <ExpressionField
                  value={name ?? ''}
                  label={t('files.name', { key })}
                  disabled={disabled}
                  placeholder="report.csv"
                  onChange={next => set(isObject(item) ? ['files', key, 'name'] : ['files', key], next)}
                />
                <label className="flex items-center gap-2 text-2xs text-fg-2">
                  <Switch
                    checked={optional}
                    disabled={disabled}
                    aria-label={t('files.optionalLabel', { key })}
                    onCheckedChange={checked =>
                      set(
                        ['files', key],
                        checked
                          ? { ...(isObject(item) ? item : {}), name: name ?? '', optional: true }
                          : isObject(item) && Object.keys(item).every(k => k === 'name' || k === 'optional')
                            ? (name ?? '')
                            : { ...(isObject(item) ? item : {}), optional: false }
                      )
                    }
                  />
                  {t('files.optional')}
                </label>
              </>
            )}
          </div>
        );
      })}
      <AddButton
        disabled={disabled}
        onClick={() => {
          let key = 'file';
          for (let n = 2; keys.includes(key); n++) key = `file_${n}`;
          replace([...entries, [key, '']]);
        }}
      >
        {t('files.add')}
      </AddButton>
    </Section>
  );
}

function OutputShareSection() {
  const t = useT('inspector');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const list = value.output_share;
  if (list !== undefined && !Array.isArray(list))
    return (
      <Section title={t('share.title')} path="output_share">
        <JsonWidget value={list} label={t('share.title')} onChange={next => set(['output_share'], next)} />
      </Section>
    );
  const items = (list ?? []) as unknown[];
  const replace = (next: unknown[]) =>
    set(['output_share'], next.length ? next : undefined, t('undo.edit', { name: 'output_share' }));
  return (
    <Section title={t('share.title')} path="output_share" description={t('share.description')}>
      {items.map((item, index) =>
        isObject(item) ? (
          <div
            key={index}
            className="flex flex-col gap-1.5 rounded-control border border-line p-2"
            data-field-path={`output_share[${index}]`}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5">
              <PlainInput
                label={t('share.key')}
                value={item.key as string | undefined}
                placeholder="KEY"
                onChange={next => set(['output_share', index, 'key'], next ?? '')}
              />
              <PlainInput
                label={t('field.name')}
                value={item.name as string | undefined}
                placeholder="NAME"
                onChange={next => set(['output_share', index, 'name'], next ?? '')}
              />
              <IconButton
                size="sm"
                label={t('share.remove')}
                icon={<X />}
                disabled={disabled}
                className="size-6 text-fg-3"
                onClick={() => replace(items.filter((_, at) => at !== index))}
              />
            </div>
            <TextWidget
              label={t('field.value')}
              value={typeof item.value === 'string' ? item.value : undefined}
              placeholder="@GV(PROCESS_EXEC_MSG_OUTPUT)"
              onChange={next => set(['output_share', index, 'value'], next ?? '')}
            />
            <Muted>
              {t.rich('share.readAs', {
                name: `@GV(${String(item.key ?? 'KEY')}_${String(item.name ?? 'NAME')})`,
                code: text => <code className="font-mono">{text}</code>
              })}
            </Muted>
          </div>
        ) : (
          <JsonWidget
            key={index}
            value={item}
            label={t('share.item')}
            onChange={next => set(['output_share', index], next)}
          />
        )
      )}
      <AddButton disabled={disabled} onClick={() => replace([...items, { key: '', name: '', value: '' }])}>
        {t('share.add')}
      </AddButton>
    </Section>
  );
}

function LogFilesSection() {
  const t = useT('inspector');
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const list = value.output;
  if (list !== undefined && !Array.isArray(list))
    return (
      <Section title={t('log.title')} path="output">
        <JsonWidget value={list} label={t('log.output')} onChange={next => set(['output'], next)} />
      </Section>
    );
  const items = (list ?? []) as unknown[];
  const replace = (next: unknown[]) =>
    set(['output'], next.length ? next : undefined, t('undo.edit', { name: 'output' }));
  return (
    <Section title={t('log.title')} path="output" description={t('log.description')}>
      {items.map((item, index) =>
        isObject(item) ? (
          <div
            key={index}
            className="flex flex-col gap-2 rounded-control border border-line p-2"
            data-field-path={`output[${index}]`}
          >
            <div className="flex items-center gap-1.5">
              <div className="min-w-0 flex-1">
                <TextWidget
                  label={t('log.fileName')}
                  value={typeof item.file_name === 'string' ? item.file_name : undefined}
                  placeholder="/var/log/process.log"
                  onChange={next => set(['output', index, 'file_name'], next ?? '')}
                />
              </div>
              <IconButton
                size="sm"
                label={t('log.remove')}
                icon={<X />}
                disabled={disabled}
                className="size-6 text-fg-3"
                onClick={() => replace(items.filter((_, at) => at !== index))}
              />
            </div>
            <ListWidget
              value={Array.isArray(item.write) ? item.write : undefined}
              onSetItem={(line, next) => set(['output', index, 'write', line], next)}
              onReplace={next => set(['output', index, 'write'], next ?? [])}
              itemLabel={line => t('log.line', { number: line + 1 })}
              addLabel={t('log.addLine')}
            />
            <div className="grid grid-cols-2 items-center gap-2">
              <label className="flex items-center gap-2 text-2xs text-fg-2">
                <Switch
                  checked={item.concat === true}
                  disabled={disabled}
                  aria-label={t('log.appendLabel')}
                  onCheckedChange={checked => set(['output', index, 'concat'], checked)}
                />
                {t('log.append')}
              </label>
              <PlainInput
                label={t('log.maxSize')}
                value={item.maxsize as string | undefined}
                placeholder={t('log.maxSizePlaceholder')}
                onChange={next => set(['output', index, 'maxsize'], next)}
              />
            </div>
          </div>
        ) : (
          <JsonWidget key={index} value={item} label={t('log.item')} onChange={next => set(['output', index], next)} />
        )
      )}
      <AddButton
        disabled={disabled}
        onClick={() => replace([...items, { file_name: '', write: ['@GV(PROCESS_EXEC_MSG_OUTPUT)\n'] }])}
      >
        {t('log.add')}
      </AddButton>
    </Section>
  );
}
