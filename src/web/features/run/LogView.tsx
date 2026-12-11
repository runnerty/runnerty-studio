import { memo, useDeferredValue, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, Copy, Search, WrapText } from 'lucide-react';
import type { LogLine } from '../../../shared/api.ts';
import { Button, Input, Tooltip, cn, toast } from '../../ui/index.ts';
import { useT } from '../../i18n/index.ts';
import { clock, copyText } from './model.ts';
import { LOG_LIMIT } from './store.ts';

/** Height of one line when lines do not wrap: the list is windowed on it. */
const ROW = 18;
const OVERSCAN = 30;
/** Distance from the bottom (px) under which the view follows new lines. */
const STICK = 24;

const EMPTY: LogLine[] = [];

function levelClass(line: LogLine): string {
  if (line.level === 'error') return 'text-error-text';
  if (line.level === 'warn') return 'text-warning';
  if (line.level === 'debug') return 'text-fg-3';
  if (line.stream === 'stderr') return 'text-(--rs-stderr-text)';
  return 'text-fg-2';
}

const Line = memo(function Line({ line, wrap, top }: { line: LogLine; wrap: boolean; top?: number }) {
  const studio = line.stream === 'studio';
  return (
    <div
      className={cn(
        'flex gap-3 px-3 font-mono text-[11px] leading-[18px]',
        wrap ? 'py-px [contain-intrinsic-size:auto_18px] [content-visibility:auto]' : 'h-[18px] whitespace-pre',
        top !== undefined && 'absolute inset-x-0',
        studio && 'bg-accent-soft/40'
      )}
      style={top !== undefined ? { top } : undefined}
    >
      <span className="w-14 shrink-0 select-none text-fg-3 tabular">{clock(line.at)}</span>
      <span
        className={cn(
          'w-12 shrink-0 select-none',
          studio ? 'text-accent-text' : line.stream === 'stderr' ? 'text-fg-3' : 'text-fg-3'
        )}
      >
        {studio ? 'studio' : line.stream}
      </span>
      <span
        className={cn(
          'min-w-0 flex-1',
          wrap ? 'whitespace-pre-wrap break-all' : 'whitespace-pre',
          studio ? 'text-(--rs-studio-log)' : levelClass(line)
        )}
      >
        {line.text || ' '}
      </span>
    </div>
  );
});

export interface LogViewProps {
  lines: LogLine[] | undefined;
  /** What to say while there is nothing (loading, waiting for the engine). */
  emptyText?: string;
  className?: string;
}

/** The engine's log: live, follows the end until the user scrolls up, windowed so 5,000 lines stay smooth. */
export function LogView({ lines = EMPTY, emptyText, className }: LogViewProps) {
  const t = useT('run');
  const [filter, setFilter] = useState('');
  const [wrap, setWrap] = useState(false);
  const [stick, setStick] = useState(true);
  const [scrollTop, setScrollTop] = useState(0);
  const [height, setHeight] = useState(400);
  const scroller = useRef<HTMLDivElement>(null);
  const deferredFilter = useDeferredValue(filter);

  const shown = useMemo(() => {
    const needle = deferredFilter.trim().toLowerCase();
    if (!needle) return lines;
    return lines.filter(line => line.text.toLowerCase().includes(needle));
  }, [lines, deferredFilter]);

  // Follow the end while stuck to it.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick) el.scrollTop = el.scrollHeight;
  }, [shown, stick, wrap]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setHeight(el.clientHeight));
    observer.observe(el);
    setHeight(el.clientHeight);
    return () => observer.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    setScrollTop(el.scrollTop);
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < STICK;
    if (atEnd !== stick) setStick(atEnd);
  };

  const jump = () => {
    setStick(true);
    const el = scroller.current;
    if (el) el.scrollTop = el.scrollHeight;
  };

  const copyAll = async () => {
    const text = lines.map(line => `${line.at} ${line.stream} ${line.text}`).join('\n');
    const ok = await copyText(text);
    toast({
      tone: ok ? 'success' : 'error',
      title: ok ? t('log.copied', { count: lines.length }) : t('copyFailed')
    });
  };

  const first = Math.max(0, Math.floor(scrollTop / ROW) - OVERSCAN);
  const last = Math.min(shown.length, Math.ceil((scrollTop + height) / ROW) + OVERSCAN);

  return (
    <div className={cn('flex min-h-0 flex-col', className)}>
      <div className="flex shrink-0 items-center gap-2 border-b border-line px-3 py-1.5">
        <Input
          size="sm"
          icon={<Search />}
          placeholder={t('log.filter')}
          aria-label={t('log.filter')}
          value={filter}
          onChange={event => setFilter(event.target.value)}
          className="w-64"
        />
        <span className="tabular text-2xs text-fg-3">
          {filter
            ? t('log.linesShown', { shown: shown.length, count: lines.length })
            : t('log.lines', { count: lines.length })}
          {lines.length >= LOG_LIMIT && ` · ${t('log.limit', { limit: LOG_LIMIT })}`}
        </span>
        <div className="flex-1" />
        <Tooltip content={wrap ? t('log.wrapOff') : t('log.wrapOn')}>
          <Button
            size="sm"
            variant={wrap ? 'ghost' : 'subtle'}
            icon={<WrapText />}
            aria-pressed={wrap}
            onClick={() => setWrap(w => !w)}
          >
            {t('log.wrap')}
          </Button>
        </Tooltip>
        <Button size="sm" variant="subtle" icon={<Copy />} disabled={!lines.length} onClick={() => void copyAll()}>
          {t('log.copyAll')}
        </Button>
      </div>
      <div className="relative min-h-0 flex-1">
        <div
          ref={scroller}
          onScroll={onScroll}
          role="log"
          aria-live="off"
          aria-label={t('log.label')}
          tabIndex={0}
          className="absolute inset-0 overflow-auto bg-canvas/60 py-1 outline-none"
        >
          {shown.length === 0 ? (
            <p className="px-3 py-3 text-xs text-fg-3">{filter ? t('log.noMatch') : (emptyText ?? t('log.empty'))}</p>
          ) : wrap ? (
            shown.map(line => <Line key={line.seq} line={line} wrap />)
          ) : (
            <div className="relative min-w-max" style={{ height: shown.length * ROW }}>
              {shown.slice(first, last).map((line, i) => (
                <Line key={line.seq} line={line} wrap={false} top={(first + i) * ROW} />
              ))}
            </div>
          )}
        </div>
        {!stick && shown.length > 0 && (
          <button
            type="button"
            onClick={jump}
            className="absolute bottom-3 left-1/2 flex h-7 -translate-x-1/2 items-center gap-1.5 rounded-full border border-line-strong bg-raised px-3 text-2xs font-medium text-fg shadow-float hover:bg-tile-hover"
          >
            <ArrowDown className="size-3.5" />
            {t('log.jump')}
          </button>
        )}
      </div>
    </div>
  );
}
