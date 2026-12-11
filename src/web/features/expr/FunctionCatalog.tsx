import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Popover } from 'radix-ui';
import { Search } from 'lucide-react';
import type { FunctionEntry } from '../../../shared/api.ts';
import { formatList, useT } from '../../i18n/index.ts';
import { Input, Spinner } from '../../ui/index.ts';
import { useFunctionCatalog } from './scope.tsx';

/**
 * The functions of the engine, by group, with signature, description and checked examples. Opens beside the
 * field; "Insert" writes `@NAME(` where the cursor is.
 */
export function FunctionCatalog({
  onInsert,
  disabled,
  trigger
}: {
  onInsert: (text: string) => void;
  disabled?: boolean;
  trigger: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const t = useT('expr');
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger
        aria-label={t('catalog.label')}
        title={t('catalog.label')}
        className="flex size-[24px] items-center justify-center rounded-[5px] text-fg-3 hover:bg-tile-hover hover:text-fg data-[state=open]:bg-tile-hover data-[state=open]:text-fg [&_svg]:size-3.5"
      >
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="left"
          align="start"
          sideOffset={10}
          collisionPadding={12}
          aria-label={t('catalog.label')}
          className="rs-pop z-50 flex max-h-[min(520px,var(--radix-popover-content-available-height))] w-[360px] flex-col overflow-hidden rounded-card border border-line-strong bg-raised shadow-float"
        >
          <CatalogBody
            disabled={disabled}
            onInsert={text => {
              setOpen(false);
              onInsert(text);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function CatalogBody({ onInsert, disabled }: { onInsert: (text: string) => void; disabled?: boolean }) {
  const { functions, known } = useFunctionCatalog();
  const [query, setQuery] = useState('');
  const t = useT('expr');
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const match = (entry: FunctionEntry) =>
      !q ||
      entry.name.toLowerCase().includes(q) ||
      entry.aliases.some(alias => alias.toLowerCase().includes(q)) ||
      entry.description.toLowerCase().includes(q);
    const byGroup = new Map<string, FunctionEntry[]>();
    for (const entry of functions.filter(match)) byGroup.set(entry.group, [...(byGroup.get(entry.group) ?? []), entry]);
    return [...byGroup.entries()];
  }, [functions, query]);
  return (
    <>
      <div className="flex flex-col gap-2 border-b border-line p-3">
        <h3 className="text-xs font-semibold text-fg">{t('catalog.title')}</h3>
        <Input
          size="sm"
          icon={<Search />}
          placeholder={t('catalog.search')}
          aria-label={t('catalog.searchLabel')}
          value={query}
          onChange={event => setQuery(event.target.value)}
          autoFocus
        />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {!known && (
          <div className="flex items-center gap-2 p-3 text-xs text-fg-3">
            <Spinner /> {t('catalog.loading')}
          </div>
        )}
        {known && groups.length === 0 && <p className="p-3 text-xs text-fg-3">{t('catalog.noMatch')}</p>}
        {groups.map(([group, entries]) => (
          <section key={group} className="mb-1">
            <h4 className="px-2 pt-2 pb-1 text-2xs font-medium text-fg-3 first-letter:uppercase">{group}</h4>
            <ul>
              {entries.map(entry => (
                <li key={entry.name} className="group rounded-[6px] px-2 py-1.5 hover:bg-tile">
                  <div className="flex items-start gap-2">
                    <code className="min-w-0 flex-1 font-mono text-[11.5px] text-cyan-text">{entry.signature}</code>
                    <button
                      type="button"
                      disabled={disabled}
                      aria-label={t('catalog.insertLabel', { call: `@${entry.name}` })}
                      onClick={() => onInsert(`@${entry.name}(`)}
                      className="h-5 shrink-0 rounded-[5px] border border-line-strong px-1.5 text-2xs font-medium text-fg-2 opacity-70 group-hover:opacity-100 hover:bg-tile-hover hover:text-fg focus-visible:opacity-100 disabled:opacity-30"
                    >
                      {t('catalog.insert')}
                    </button>
                  </div>
                  <p className="mt-0.5 text-2xs text-fg-2">{entry.description}</p>
                  {entry.aliases.length > 0 && (
                    <p className="mt-0.5 text-2xs text-fg-3">
                      {t('catalog.aliases', { aliases: formatList(entry.aliases.map(alias => `@${alias}`)) })}
                    </p>
                  )}
                  {entry.examples.slice(0, 2).map(example => (
                    <p key={example.expression} className="mt-0.5 truncate font-mono text-[10.5px] text-fg-3">
                      {example.expression}
                      {example.result !== undefined && <> → {JSON.stringify(example.result)}</>}
                      {example.like && <> ({example.like})</>}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}
