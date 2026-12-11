import { useId, useMemo, useRef, useState } from 'react';
import { Globe, X } from 'lucide-react';
import { useT } from '../../../../i18n/index.ts';
import { IconButton, cn } from '../../../../ui/index.ts';
import { TIME_ZONES, browserZone, isZone, offsetText } from './time.ts';

const MAX_SHOWN = 60;

/**
 * A time zone with search: the IANA zones of the browser, each with its offset now. Typing filters
 * (`madrid`, `new york`, `+09`); Enter picks the highlighted one. A text that is not a zone can still be used as
 * written (an expression). Empty means the machine's zone (the caller says so).
 */
export function TimeZonePicker({
  value,
  onChange,
  label,
  disabled,
  id,
  describedBy,
  placeholder
}: {
  value: string | undefined;
  /** undefined: no time zone. */
  onChange: (value: string | undefined) => void;
  label: string;
  disabled?: boolean;
  id?: string;
  describedBy?: string;
  placeholder?: string;
}) {
  const t = useT('inspector');
  const ownId = useId();
  const inputId = id ?? ownId;
  const listId = `${ownId}-list`;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const local = browserZone();

  const matches = useMemo(() => {
    const words = query.trim().toLowerCase().replace(/\s+/g, '_');
    const now = new Date();
    const all = TIME_ZONES.map(zone => ({ zone, offset: offsetText(zone, now) }));
    if (!words) {
      // Common first: this browser's zone, then the rest in order.
      return [...all.filter(item => item.zone === local), ...all.filter(item => item.zone !== local)];
    }
    const offset = words.replace(/^utc/, '');
    const byOffset = /^[+-]?\d/.test(offset) ? (/^[+-]/.test(offset) ? offset : `+${offset}`) : null;
    return all.filter(
      item =>
        item.zone.toLowerCase().includes(words) ||
        (byOffset !== null && item.offset.replace('−', '-').toLowerCase().includes(byOffset))
    );
  }, [query, local]);
  const shown = matches.slice(0, MAX_SHOWN);
  const typed = query.trim();
  const asWritten = typed !== '' && !TIME_ZONES.includes(typed) ? typed : null;
  const items = [
    ...shown.map(item => ({ value: item.zone, offset: item.offset })),
    ...(asWritten ? [{ value: asWritten, offset: '' }] : [])
  ];

  const choose = (zone: string | undefined) => {
    onChange(zone);
    setOpen(false);
    setQuery('');
    input.current?.blur();
  };
  const offsetNow = value && isZone(value) ? offsetText(value) : '';

  return (
    <div className="relative min-w-0">
      <div
        className={cn(
          'flex h-7 min-w-0 items-center gap-1.5 rounded-control border border-line bg-tile pr-1 pl-2 transition-colors',
          'hover:border-line-strong focus-within:border-line-focus',
          disabled && 'opacity-45'
        )}
      >
        <Globe className="size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
        <input
          ref={input}
          id={inputId}
          role="combobox"
          aria-label={label}
          aria-describedby={describedBy}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          placeholder={open ? t('zone.search') : (placeholder ?? t('zone.machine'))}
          value={open ? query : (value ?? '')}
          onFocus={() => {
            setOpen(true);
            setQuery('');
            setActive(0);
          }}
          onBlur={() => setOpen(false)}
          onChange={event => {
            setQuery(event.target.value);
            setActive(0);
          }}
          onKeyDown={event => {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActive(index => Math.min(index + 1, items.length - 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActive(index => Math.max(index - 1, 0));
            } else if (event.key === 'Enter') {
              event.preventDefault();
              if (items[active]) choose(items[active].value);
            } else if (event.key === 'Escape') {
              setOpen(false);
              input.current?.blur();
            }
          }}
          className="min-w-0 flex-1 bg-transparent font-mono text-xs text-fg outline-none placeholder:text-fg-3"
        />
        {!open && offsetNow && <span className="shrink-0 tabular text-2xs text-fg-3">{offsetNow}</span>}
        {!open && value !== undefined && !disabled && (
          <IconButton
            size="sm"
            label={t('clear', { name: label })}
            icon={<X />}
            onClick={() => choose(undefined)}
            className="size-5 shrink-0 text-fg-3 [&_svg]:size-3"
          />
        )}
      </div>
      {open && (
        <ul
          id={listId}
          role="listbox"
          aria-label={t('zone.list', { label })}
          className="absolute top-8 right-0 left-0 z-30 max-h-56 overflow-y-auto rounded-control border border-line-strong bg-raised p-1 shadow-float"
        >
          {items.length === 0 && (
            <li role="option" aria-disabled="true" aria-selected={false} className="px-2 py-1.5 text-2xs text-fg-3">
              {t('zone.noMatch')}
            </li>
          )}
          {items.map((item, index) => (
            <li
              key={item.value}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={item.value === value}
              onMouseDown={event => {
                event.preventDefault();
                choose(item.value);
              }}
              onMouseEnter={() => setActive(index)}
              className={cn(
                'flex cursor-default items-center gap-2 rounded-[5px] px-2 py-1 text-xs',
                index === active ? 'bg-tile-hover text-fg' : 'text-fg-2'
              )}
            >
              <span className="min-w-0 flex-1 truncate font-mono text-[11.5px]">
                {item.offset ? item.value : t('zone.asWritten', { value: item.value })}
              </span>
              {item.value === local && <span className="text-2xs text-fg-3">{t('zone.thisBrowser')}</span>}
              <span className="shrink-0 tabular text-2xs text-fg-3">{item.offset}</span>
            </li>
          ))}
          {matches.length > MAX_SHOWN && (
            <li role="option" aria-disabled="true" aria-selected={false} className="px-2 py-1 text-2xs text-fg-3">
              {t('zone.more', { number: matches.length - MAX_SHOWN })}
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
