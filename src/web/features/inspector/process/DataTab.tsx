import { X } from 'lucide-react';
import { isObject, type JsonPath } from '../../../../shared/jsonedit.ts';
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
  const { value, set } = useElement();
  const outputs = value.outputs;
  return (
    <>
      <Section
        title="Outputs"
        path="outputs"
        description={
          <>
            Values of this execution, read elsewhere with{' '}
            <code className="font-mono text-fg-2">@OUT({processId || 'ID'}, name)</code>.
          </>
        }
      >
        <FieldFrame label="Outputs" path={['outputs']} deep labelHidden>
          {() =>
            outputs === undefined || isObject(outputs) ? (
              <KeyValueWidget
                value={outputs as Record<string, unknown> | undefined}
                onSet={(key, next) => set(['outputs', key], next)}
                onReplace={next => set(['outputs'], next, 'Edit outputs')}
                keyLabel="Name"
                valueLabel="Expression"
                addLabel="Add output"
                newKey="name"
                empty="No outputs."
              />
            ) : (
              <JsonWidget value={outputs} label="Outputs" onChange={next => set(['outputs'], next)} />
            )
          }
        </FieldFrame>
      </Section>
      <FilesSection processId={processId} />
      <OutputShareSection />
      <LogFilesSection />
      <Section title="Rows" path="output_iterable">
        <FieldFrame
          label="Output iterable"
          path={['output_iterable']}
          help="Which value is the list of rows of an iterable chain (PROCESS_EXEC_DATA_OUTPUT)."
        >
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
        <FieldFrame label="Output order" path={['output_order']} deep help='Sort the rows: "TYPE", "LEVEL desc".'>
          {() =>
            value.output_order === undefined || Array.isArray(value.output_order) ? (
              <ListWidget
                value={value.output_order as unknown[] | undefined}
                onSetItem={(index, next) => set(['output_order', index], next)}
                onReplace={next => set(['output_order'], next)}
                itemLabel={index => `Sort key ${index + 1}`}
                addLabel="Add sort key"
              />
            ) : (
              <JsonWidget
                value={value.output_order}
                label="Output order"
                onChange={next => set(['output_order'], next)}
              />
            )
          }
        </FieldFrame>
        <ConditionField
          name="output_filter"
          label="Output filter"
          help="Keeps the rows of the data output that meet it."
          onEditJson={onEditJson}
        />
      </Section>
    </>
  );
}

function FilesSection({ processId }: { processId: string }) {
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const files = value.files;
  if (files !== undefined && !isObject(files))
    return (
      <Section title="Files" path="files">
        <JsonWidget value={files} label="Files" onChange={next => set(['files'], next)} />
      </Section>
    );
  const entries = Object.entries(files ?? {});
  const keys = entries.map(([key]) => key);
  const replace = (next: [string, unknown][]) =>
    set(['files'], next.length ? Object.fromEntries(next) : undefined, 'Edit files');
  return (
    <Section
      title="Files"
      path="files"
      description={
        <>
          A fresh path per execution. Here <code className="font-mono text-fg-2">@FILE(name)</code>, elsewhere{' '}
          <code className="font-mono text-fg-2">@FILE({processId || 'ID'}, name)</code>.
        </>
      }
    >
      {entries.length === 0 && <Muted>No files.</Muted>}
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
                aria-label={`Key of file ${key}`}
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
              <span className="min-w-0 flex-1 truncate text-2xs text-fg-3">letters, digits, _ and -</span>
              <IconButton
                size="sm"
                label={`Remove file ${key}`}
                icon={<X />}
                disabled={disabled}
                className="size-6 text-fg-3"
                onClick={() => replace(entries.filter(([other]) => other !== key))}
              />
            </div>
            {odd ? (
              <JsonWidget value={item} label={`File ${key}`} onChange={next => set(['files', key], next)} />
            ) : (
              <>
                <ExpressionField
                  value={name ?? ''}
                  label={`File name of ${key}`}
                  disabled={disabled}
                  placeholder="report.csv"
                  onChange={next => set(isObject(item) ? ['files', key, 'name'] : ['files', key], next)}
                />
                <label className="flex items-center gap-2 text-2xs text-fg-2">
                  <Switch
                    checked={optional}
                    disabled={disabled}
                    aria-label={`File ${key} is optional`}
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
                  Optional: a missing file does not fail the process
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
        Add file
      </AddButton>
    </Section>
  );
}

function OutputShareSection() {
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const list = value.output_share;
  if (list !== undefined && !Array.isArray(list))
    return (
      <Section title="Output share" path="output_share">
        <JsonWidget value={list} label="Output share" onChange={next => set(['output_share'], next)} />
      </Section>
    );
  const items = (list ?? []) as unknown[];
  const replace = (next: unknown[]) => set(['output_share'], next.length ? next : undefined, 'Edit output_share');
  return (
    <Section
      title="Output share"
      path="output_share"
      description="Global values (@GV(KEY_NAME)) for every chain until rewritten. Prefer outputs inside one execution."
    >
      {items.map((item, index) =>
        isObject(item) ? (
          <div
            key={index}
            className="flex flex-col gap-1.5 rounded-control border border-line p-2"
            data-field-path={`output_share[${index}]`}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] items-center gap-1.5">
              <PlainInput
                label="Key"
                value={item.key as string | undefined}
                placeholder="KEY"
                onChange={next => set(['output_share', index, 'key'], next ?? '')}
              />
              <PlainInput
                label="Name"
                value={item.name as string | undefined}
                placeholder="NAME"
                onChange={next => set(['output_share', index, 'name'], next ?? '')}
              />
              <IconButton
                size="sm"
                label="Remove shared value"
                icon={<X />}
                disabled={disabled}
                className="size-6 text-fg-3"
                onClick={() => replace(items.filter((_, at) => at !== index))}
              />
            </div>
            <TextWidget
              label="Value"
              value={typeof item.value === 'string' ? item.value : undefined}
              placeholder="@GV(PROCESS_EXEC_MSG_OUTPUT)"
              onChange={next => set(['output_share', index, 'value'], next ?? '')}
            />
            <Muted>
              Read as{' '}
              <code className="font-mono">
                @GV({String(item.key ?? 'KEY')}_{String(item.name ?? 'NAME')})
              </code>
            </Muted>
          </div>
        ) : (
          <JsonWidget
            key={index}
            value={item}
            label="Shared value"
            onChange={next => set(['output_share', index], next)}
          />
        )
      )}
      <AddButton disabled={disabled} onClick={() => replace([...items, { key: '', name: '', value: '' }])}>
        Add shared value
      </AddButton>
    </Section>
  );
}

function LogFilesSection() {
  const { value, set } = useElement();
  const { disabled } = useFormEnv();
  const list = value.output;
  if (list !== undefined && !Array.isArray(list))
    return (
      <Section title="Log files" path="output">
        <JsonWidget value={list} label="Output" onChange={next => set(['output'], next)} />
      </Section>
    );
  const items = (list ?? []) as unknown[];
  const replace = (next: unknown[]) => set(['output'], next.length ? next : undefined, 'Edit output');
  return (
    <Section title="Log files" path="output" description="Lines written to files when the process ends (output).">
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
                  label="File name"
                  value={typeof item.file_name === 'string' ? item.file_name : undefined}
                  placeholder="/var/log/process.log"
                  onChange={next => set(['output', index, 'file_name'], next ?? '')}
                />
              </div>
              <IconButton
                size="sm"
                label="Remove log file"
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
              itemLabel={line => `Line ${line + 1}`}
              addLabel="Add line"
            />
            <div className="grid grid-cols-2 items-center gap-2">
              <label className="flex items-center gap-2 text-2xs text-fg-2">
                <Switch
                  checked={item.concat === true}
                  disabled={disabled}
                  aria-label="Append to the file"
                  onCheckedChange={checked => set(['output', index, 'concat'], checked)}
                />
                Append
              </label>
              <PlainInput
                label="Max size"
                value={item.maxsize as string | undefined}
                placeholder="max size: 10mb"
                onChange={next => set(['output', index, 'maxsize'], next)}
              />
            </div>
          </div>
        ) : (
          <JsonWidget key={index} value={item} label="Log file" onChange={next => set(['output', index], next)} />
        )
      )}
      <AddButton
        disabled={disabled}
        onClick={() => replace([...items, { file_name: '', write: ['@GV(PROCESS_EXEC_MSG_OUTPUT)\n'] }])}
      >
        Add log file
      </AddButton>
    </Section>
  );
}
