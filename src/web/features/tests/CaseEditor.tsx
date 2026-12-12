/**
 * The editor of a case, next to its graph: Case (name, chain, at, custom_values, input/item/items, description,
 * and where each one is written), Simulate and Expect. It writes through the model's operations only: keys it
 * does not know are kept.
 */
import { useState } from 'react';
import type { ReactNode } from 'react';
import { X } from 'lucide-react';
import { isObject } from '../../../shared/jsonedit.ts';
import { renameCase, type TestLevel } from '../../../shared/model/index.ts';
import { Badge, IconButton, Select, Tabs, TabsContent, TabsList, TabsTrigger, Tooltip } from '../../ui/index.ts';
import { FormEnvProvider } from '../forms/index.ts';
import { typing, type CaseContext } from './context.ts';
import { ExpectEditor } from './ExpectEditor.tsx';
import { AtField, CommitInput, JsonField, KvEditor, LevelToggle, Row, TextValue } from './fields.tsx';
import { targetsOf } from './model.ts';
import { SimulateEditor } from './SimulateEditor.tsx';
import { useT } from '../../i18n/index.ts';
import { useChainReads } from '../run/ValuesForm.tsx';

export type EditorTab = 'case' | 'simulate' | 'expect';

function SharedBadge({ shared }: { shared: boolean }) {
  const t = useT('tests');
  if (!shared) return null;
  return (
    <Tooltip content={t('editor.shared')}>
      <span tabIndex={0} className="inline-flex">
        <span className="text-2xs text-fg-3">{t('word.shared')}</span>
      </span>
    </Tooltip>
  );
}

/** The values the chain reads that nothing defines and the case does not give (as the Run dialog lists them). */
function CaseReads({
  chainId,
  values,
  disabled,
  onAdd
}: {
  chainId: string;
  values: Record<string, unknown>;
  disabled: boolean;
  onAdd: (names: string[]) => void;
}) {
  const t = useT('tests');
  const reads = useChainReads(chainId);
  const missing = (reads.data?.reads ?? []).filter(read => !Object.hasOwn(values, read.name));
  if (!missing.length) return null;
  const names = missing.map(read => (read.required ? t('reads.required', { name: read.name }) : read.name)).join(', ');
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-2xs text-fg-3">
      <span>{t('reads.missing', { count: missing.length, names })}</span>
      <button
        type="button"
        disabled={disabled}
        className="font-medium text-fg-2 underline underline-offset-2 hover:text-fg disabled:opacity-40"
        onClick={() => onAdd(missing.map(read => read.name))}
      >
        {t('reads.add', { count: missing.length })}
      </button>
    </p>
  );
}

function CaseFields({ context }: { context: CaseContext }) {
  const t = useT('tests');
  const { info, file, project } = context;
  const disabled = !context.writable;
  const [levels, setLevels] = useState<Record<string, TestLevel>>({});
  const levelOf = (key: string): TestLevel => levels[key] ?? info.sources[key] ?? 'case';
  const shared = (key: string) => file.multi && info.sources[key] === 'shared';
  const set = (key: string, path: (string | number)[], value: unknown, coalesce = false) =>
    context.set(path, value, {
      level: levelOf(key),
      ...(coalesce ? { coalesceKey: typing(context, path) } : {})
    });
  const field = (key: string, label: ReactNode, control: ReactNode, help?: ReactNode, removable = false) => (
    <Row
      key={key}
      label={
        <span className="flex items-center gap-2">
          {label}
          <SharedBadge shared={shared(key)} />
        </span>
      }
      help={help}
      actions={
        <>
          {file.multi && info.effective[key] !== undefined && key !== 'name' && (
            <LevelToggle
              value={levelOf(key)}
              onChange={level => setLevels(l => ({ ...l, [key]: level }))}
              shared={shared(key)}
            />
          )}
          {removable && info.effective[key] !== undefined && (
            <IconButton
              size="sm"
              label={t('word.remove', { key })}
              icon={<X />}
              disabled={disabled}
              onClick={() => set(key, [key], undefined)}
            />
          )}
        </>
      }
    >
      {control}
    </Row>
  );
  const targets = targetsOf(project);
  const target = info.target ?? '';
  const options =
    targets.some(item => item.value === target) || !target ? targets : [...targets, { value: target, chain: target }];
  const chain = info.chain ? project.chains.find(c => c.id === info.chain) : undefined;
  const iterable = isObject(chain?.value) && chain.value.iterable !== undefined;
  const effective = info.effective;
  return (
    <FormEnvProvider value={{ disabled, diagnostics: [] }}>
      <div className="flex flex-col gap-4 p-3">
        {field(
          'name',
          t('editor.name'),
          <CommitInput
            value={info.named ? info.name : ''}
            placeholder={info.name}
            label={t('editor.name.label')}
            disabled={disabled}
            onCommit={name => context.run(doc => renameCase(doc, info.index, name))}
          />,
          t('editor.name.help')
        )}
        {field(
          'chain',
          t('editor.chain'),
          <Select
            size="sm"
            label={t('editor.chain.label')}
            value={target}
            disabled={disabled}
            onValueChange={value => set('chain', ['chain'], value)}
            options={options.map(item => ({
              value: item.value,
              label: <span className="font-mono">{item.value}</span>
            }))}
            className="w-full"
          />,
          info.forEach ? t('editor.chain.help') : undefined
        )}
        {field(
          'at',
          'at',
          <AtField value={effective.at} disabled={disabled} onChange={value => set('at', ['at'], value)} />,
          t('editor.at.help')
        )}
        {field(
          'custom_values',
          'custom_values',
          <div className="flex flex-col gap-1.5">
            <KvEditor
              value={isObject(effective.custom_values) ? effective.custom_values : undefined}
              disabled={disabled}
              newKey="NAME"
              addLabel={t('editor.values.add')}
              empty={t('editor.values.empty')}
              onChange={value => set('custom_values', ['custom_values'], value)}
              onSet={(key, value) => set('custom_values', ['custom_values', key], value)}
            />
            {info.chain && (
              <CaseReads
                chainId={info.chain}
                values={isObject(effective.custom_values) ? effective.custom_values : {}}
                disabled={disabled}
                onAdd={names =>
                  set('custom_values', ['custom_values'], {
                    ...(isObject(effective.custom_values) ? effective.custom_values : {}),
                    ...Object.fromEntries(names.map(name => [name, '']))
                  })
                }
              />
            )}
          </div>,
          undefined,
          true
        )}
        {(iterable || effective.input !== undefined) &&
          field(
            'input',
            'input',
            <JsonField value={effective.input} label="input" onChange={value => set('input', ['input'], value)} />,
            t('editor.input.help'),
            true
          )}
        {(info.forEach !== undefined || effective.item !== undefined) &&
          field(
            'item',
            'item',
            <JsonField value={effective.item} label="item" onChange={value => set('item', ['item'], value)} />,
            t('editor.item.help'),
            true
          )}
        {(info.forEach !== undefined || effective.items !== undefined) &&
          field(
            'items',
            'items',
            <JsonField value={effective.items} label="items" onChange={value => set('items', ['items'], value)} />,
            t('editor.items.help'),
            true
          )}
        {field(
          'description',
          t('editor.description'),
          <TextValue
            value={typeof effective.description === 'string' ? effective.description : ''}
            label={t('editor.description')}
            disabled={disabled}
            onChange={value => set('description', ['description'], value === '' ? undefined : value, true)}
          />,
          t('editor.description.help')
        )}
      </div>
    </FormEnvProvider>
  );
}

export function CaseEditor({
  context,
  tab,
  onTabChange,
  selectedId,
  notSimulated,
  unknownSimulations
}: {
  context: CaseContext;
  tab: EditorTab;
  onTabChange: (tab: EditorTab) => void;
  selectedId?: string;
  notSimulated?: string[];
  unknownSimulations?: { id: string; suggestion?: string }[];
}) {
  const t = useT('tests');
  const simulate = isObject(context.info.effective.simulate) ? context.info.effective.simulate : {};
  const expected = isObject(context.info.effective.expect) ? context.info.effective.expect : undefined;
  const asserted = expected
    ? (isObject(expected.processes) ? Object.keys(expected.processes).length : 0) +
      (Array.isArray(expected.notifications) ? expected.notifications.length : 0) +
      (expected.status !== undefined ? 1 : 0)
    : 0;
  return (
    <Tabs value={tab} onValueChange={value => onTabChange(value as EditorTab)} className="flex h-full min-h-0 flex-col">
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-2 py-1.5">
        <TabsList aria-label={t('editor.label')}>
          <TabsTrigger value="case">{t('editor.case')}</TabsTrigger>
          <TabsTrigger value="simulate" count={Object.keys(simulate).length}>
            {t('editor.simulate')}
          </TabsTrigger>
          <TabsTrigger value="expect" count={asserted}>
            {t('editor.expect')}
          </TabsTrigger>
        </TabsList>
        {!context.writable && <Badge tone="outline">{t('word.readOnly')}</Badge>}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <TabsContent value="case">
          <CaseFields context={context} />
        </TabsContent>
        <TabsContent value="simulate">
          <SimulateEditor
            context={context}
            selectedId={selectedId}
            notSimulated={notSimulated}
            unknownSimulations={unknownSimulations}
          />
        </TabsContent>
        <TabsContent value="expect">
          <ExpectEditor context={context} selectedId={selectedId} />
        </TabsContent>
      </div>
    </Tabs>
  );
}
