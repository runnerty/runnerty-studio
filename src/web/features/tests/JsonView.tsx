import { useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '../../ui/index.ts';
import { useT } from '../../i18n/index.ts';

/** A read-only JSON tree: objects and lists fold; texts keep their quotes; long texts wrap. */
export function JsonView({ value, className, open = 2 }: { value: unknown; className?: string; open?: number }) {
  return (
    <div className={cn('overflow-x-auto rounded-control border border-line bg-tile/60 px-2.5 py-2', className)}>
      <div className="font-mono text-[11.5px] leading-[18px]">
        <Node value={value} depth={0} open={open} />
      </div>
    </div>
  );
}

function Scalar({ value }: { value: unknown }) {
  if (typeof value === 'string')
    return <span className="whitespace-pre-wrap break-all text-(--rs-json-string)">{JSON.stringify(value)}</span>;
  if (typeof value === 'number') return <span className="text-(--rs-json-number)">{String(value)}</span>;
  if (typeof value === 'boolean' || value === null)
    return <span className="text-(--rs-json-literal)">{String(value)}</span>;
  return <span className="text-fg-3">{value === undefined ? 'undefined' : String(value)}</span>;
}

function Node({ value, depth, open, label }: { value: unknown; depth: number; open: number; label?: ReactNode }) {
  const t = useT('tests');
  const composite = value !== null && typeof value === 'object';
  const entries = composite
    ? Array.isArray(value)
      ? value.map((item, index) => [String(index), item] as const)
      : Object.entries(value as Record<string, unknown>)
    : [];
  const [expanded, setExpanded] = useState(depth < open || entries.length <= 1);
  const brackets = Array.isArray(value) ? ['[', ']'] : ['{', '}'];
  const head = label !== undefined ? <span className="text-fg-2">{label}: </span> : null;
  if (!composite)
    return (
      <div className="pl-3.5">
        {head}
        <Scalar value={value} />
      </div>
    );
  if (entries.length === 0)
    return (
      <div className="pl-3.5">
        {head}
        <span className="text-fg-3">{brackets.join('')}</span>
      </div>
    );
  return (
    <div>
      <button
        type="button"
        onClick={() => setExpanded(e => !e)}
        aria-expanded={expanded}
        className="flex items-center text-left hover:text-fg"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn('size-3.5 shrink-0 text-fg-3 transition-transform', expanded && 'rotate-90')}
        />
        {head}
        <span className="text-fg-3">
          {brackets[0]}
          {!expanded && (
            <>
              {' '}
              {Array.isArray(value)
                ? t('json.items', { count: entries.length })
                : entries.map(([key]) => key).join(', ')}{' '}
              {brackets[1]}
            </>
          )}
        </span>
      </button>
      {expanded && (
        <>
          <div className="ml-[7px] border-l border-line pl-2">
            {entries.map(([key, item]) => (
              <Node
                key={key}
                value={item}
                depth={depth + 1}
                open={open}
                label={Array.isArray(value) ? undefined : key}
              />
            ))}
          </div>
          <div className="pl-3.5 text-fg-3">{brackets[1]}</div>
        </>
      )}
    </div>
  );
}
