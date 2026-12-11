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

export type EditorTab = 'case' | 'simulate' | 'expect';

function SharedBadge({ shared }: { shared: boolean }) {
  if (!shared) return null;
  return (
    <Tooltip content="Written outside tests: every case of the file has it unless it writes its own.">
      <span tabIndex={0} className="inline-flex">
        <Badge tone="outline">shared</Badge>
      </span>
    </Tooltip>
  );
}

function CaseFields({ context }: { context: CaseContext }) {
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
              label={`Remove ${key}`}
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
    targets.some(t => t.value === target) || !target ? targets : [...targets, { value: target, chain: target }];
  const chain = info.chain ? project.chains.find(c => c.id === info.chain) : undefined;
  const iterable = isObject(chain?.value) && chain.value.iterable !== undefined;
  const effective = info.effective;
  return (
    <FormEnvProvider value={{ disabled, diagnostics: [] }}>
      <div className="flex flex-col gap-4 p-3">
        {field(
          'name',
          'Name',
          <CommitInput
            value={info.named ? info.name : ''}
            placeholder={info.name}
            label="Name of the case"
            disabled={disabled}
            onCommit={name => context.run(doc => renameCase(doc, info.index, name))}
          />,
          'runnerty test --name finds a case by a part of its name.'
        )}
        {field(
          'chain',
          'Chain',
          <Select
            size="sm"
            label="Chain of the case"
            value={target}
            disabled={disabled}
            onValueChange={value => set('chain', ['chain'], value)}
            options={options.map(t => ({ value: t.value, label: <span className="font-mono">{t.value}</span> }))}
            className="w-full"
          />,
          info.forEach ? 'Runs only the rows of the for_each, with the rows given in item / items.' : undefined
        )}
        {field(
          'at',
          'at',
          <AtField value={effective.at} disabled={disabled} onChange={value => set('at', ['at'], value)} />,
          'The date the run is scheduled for: @SCHEDULED_AT and CHAIN_SCHEDULED_AT.'
        )}
        {field(
          'custom_values',
          'custom_values',
          <KvEditor
            value={isObject(effective.custom_values) ? effective.custom_values : undefined}
            disabled={disabled}
            newKey="NAME"
            addLabel="Add a value"
            empty="The chain's own values. Values here override them, as --custom_values does."
            onChange={value => set('custom_values', ['custom_values'], value)}
            onSet={(key, value) => set('custom_values', ['custom_values', key], value)}
          />,
          undefined,
          true
        )}
        {(iterable || effective.input !== undefined) &&
          field(
            'input',
            'input',
            <JsonField value={effective.input} label="input" onChange={value => set('input', ['input'], value)} />,
            'The list of iterations of an iterable chain.',
            true
          )}
        {(info.forEach !== undefined || effective.item !== undefined) &&
          field(
            'item',
            'item',
            <JsonField value={effective.item} label="item" onChange={value => set('item', ['item'], value)} />,
            'One row for the for_each (or items for several).',
            true
          )}
        {(info.forEach !== undefined || effective.items !== undefined) &&
          field(
            'items',
            'items',
            <JsonField value={effective.items} label="items" onChange={value => set('items', ['items'], value)} />,
            'The rows the for_each receives.',
            true
          )}
        {field(
          'description',
          'Description',
          <TextValue
            value={typeof effective.description === 'string' ? effective.description : ''}
            label="Description"
            disabled={disabled}
            onChange={value => set('description', ['description'], value === '' ? undefined : value, true)}
          />,
          'Free text: runnerty test does not read it.'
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
        <TabsList aria-label="Edit the case">
          <TabsTrigger value="case">Case</TabsTrigger>
          <TabsTrigger value="simulate" count={Object.keys(simulate).length}>
            Simulate
          </TabsTrigger>
          <TabsTrigger value="expect" count={asserted}>
            Expect
          </TabsTrigger>
        </TabsList>
        {!context.writable && <Badge tone="outline">read only</Badge>}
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
