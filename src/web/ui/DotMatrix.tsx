import { useId } from 'react';
import { cn } from './cn.ts';
import { seriesFill } from './Stats.tsx';
import type { SeriesTone } from './Stats.tsx';
import { useT } from '../i18n/index.ts';

export interface DotMatrixDatum {
  label: string;
  value: number;
  tone?: SeriesTone;
  /** Text under the label (a count, a unit). */
  sublabel?: string;
}

export interface DotMatrixProps {
  data: DotMatrixDatum[];
  /** Height of a bar in dots. */
  rows?: number;
  /** Width of a bar in dots. */
  cols?: number;
  /** Side of a dot and the gap between dots, in px. */
  dot?: number;
  gap?: number;
  /** Value of a full bar; defaults to the largest value. */
  max?: number;
  /** Number of dotted grid lines with their value on the right (0 = none). */
  ticks?: number;
  formatTick?: (value: number) => string;
  className?: string;
  /** Accessible summary of the chart. */
  label: string;
}

/**
 * Bars drawn as stacks of small squares (the "pixel matrix" of the reference), filled from the bottom,
 * row by row. Unfilled positions are faint, so the matrix reads as a grid. Values are in the accessible label
 * and under each bar; the chart itself is decoration over them.
 */
export function DotMatrix({
  data,
  rows = 22,
  cols = 6,
  dot = 6,
  gap = 2,
  max,
  ticks = 4,
  formatTick = v => String(Math.round(v)),
  className,
  label
}: DotMatrixProps) {
  const top = Math.max(max ?? 0, ...data.map(d => d.value), 1);
  const step = dot + gap;
  const width = cols * step - gap;
  const height = rows * step - gap;
  return (
    <figure className={cn('flex flex-col gap-2', className)} aria-label={label} role="group">
      <div className="relative" style={{ height }}>
        {ticks > 0 &&
          Array.from({ length: ticks }, (_, i) => {
            const fraction = (i + 1) / ticks;
            return (
              <div
                key={i}
                aria-hidden="true"
                className="absolute inset-x-0 flex items-center gap-2"
                style={{ bottom: fraction * height - 0.5 }}
              >
                <div className="dotted-rule flex-1" />
                <span className="tabular w-9 shrink-0 text-right text-[10px] leading-none text-fg-3">
                  {formatTick(top * fraction)}
                </span>
              </div>
            );
          })}
        <div
          className={cn('absolute inset-y-0 left-0 flex items-end justify-around', ticks > 0 ? 'right-11' : 'right-0')}
        >
          {data.map(d => (
            <Bar
              key={d.label}
              value={d.value}
              top={top}
              rows={rows}
              cols={cols}
              dot={dot}
              step={step}
              width={width}
              height={height}
              tone={d.tone ?? 'accent'}
            />
          ))}
        </div>
      </div>
      <div className={cn('flex justify-around', ticks > 0 && 'mr-11')} aria-hidden="true">
        {data.map(d => (
          <div key={d.label} className="min-w-0 flex-1 px-1 text-center">
            <div className="truncate text-2xs text-fg-2" title={d.label}>
              {d.label}
            </div>
            {d.sublabel && <div className="tabular truncate text-[10px] text-fg-3">{d.sublabel}</div>}
          </div>
        ))}
      </div>
      {/* The values as a list, for screen readers (the bars are a picture of it). */}
      <ul className="sr-only">
        {data.map(d => (
          <li key={d.label}>
            {d.label}: {d.value}
            {d.sublabel ? ` (${d.sublabel})` : ''}
          </li>
        ))}
      </ul>
    </figure>
  );
}

function Bar({
  value,
  top,
  rows,
  cols,
  dot,
  step,
  width,
  height,
  tone
}: {
  value: number;
  top: number;
  rows: number;
  cols: number;
  dot: number;
  step: number;
  width: number;
  height: number;
  tone: SeriesTone;
}) {
  const filled = Math.round((Math.max(0, value) / top) * rows * cols);
  const cells: { x: number; y: number; on: boolean }[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const index = r * cols + c; // r = 0 is the bottom row
      cells.push({ x: c * step, y: height - dot - r * step, on: index < filled });
    }
  }
  return (
    <svg width={width} height={height} aria-hidden="true" className="shrink-0 overflow-visible">
      {cells.map((cell, i) => (
        <rect
          key={i}
          x={cell.x}
          y={cell.y}
          width={dot}
          height={dot}
          rx={1}
          fill={cell.on ? seriesFill[tone] : 'color-mix(in srgb, var(--rs-ink) 3.5%, transparent)'}
        />
      ))}
    </svg>
  );
}

export interface DotGridColumn {
  /** Label under the column (a day). */
  label: string;
  /** One value per row; `null` = outside what the data covers (drawn hollow), 0 = covered and empty. */
  cells: (number | null)[];
}

/**
 * A matrix of squares (columns × rows), lit by value: a calendar heat map of the pixel style. Positions the data
 * does not cover are hollow, never empty-looking: "no data" and "nothing happens" must not look alike.
 */
export function DotGrid({
  columns,
  rowLabels,
  tone = 'accent',
  dot = 9,
  gap = 3,
  label,
  className,
  cellTitle
}: {
  columns: DotGridColumn[];
  /** Labels at the left, one per row; empty strings skip a row's label. */
  rowLabels?: string[];
  tone?: SeriesTone;
  dot?: number;
  gap?: number;
  label: string;
  className?: string;
  cellTitle?: (column: number, row: number, value: number | null) => string;
}) {
  const id = useId();
  const t = useT('ui');
  const rows = Math.max(0, ...columns.map(c => c.cells.length));
  const max = Math.max(1, ...columns.flatMap(c => c.cells.map(v => v ?? 0)));
  const step = dot + gap;
  const labelWidth = rowLabels ? 42 : 0;
  const width = labelWidth + columns.length * step;
  const height = rows * step + 16;
  return (
    <figure role="group" aria-label={label} className={cn('overflow-x-auto', className)}>
      <svg width={width} height={height} aria-hidden="true">
        <title id={`${id}-t`}>{label}</title>
        {rowLabels?.map((text, r) =>
          text ? (
            <text
              key={r}
              x={0}
              y={r * step + dot - 1}
              fontSize={9.5}
              fill="var(--rs-fg-3)"
              fontFamily="var(--rs-font-sans)"
            >
              {text}
            </text>
          ) : null
        )}
        {columns.map((column, c) => (
          <g key={c} transform={`translate(${labelWidth + c * step},0)`}>
            {column.cells.map((v, r) => {
              const lit = v !== null && v > 0;
              return (
                <rect
                  key={r}
                  y={r * step}
                  width={dot}
                  height={dot}
                  rx={1.5}
                  fill={
                    lit
                      ? seriesFill[tone]
                      : v === null
                        ? 'transparent'
                        : 'color-mix(in srgb, var(--rs-ink) 5%, transparent)'
                  }
                  fillOpacity={lit ? 0.35 + 0.65 * ((v as number) / max) : 1}
                  stroke={v === null ? 'color-mix(in srgb, var(--rs-ink) 6%, transparent)' : 'none'}
                  strokeDasharray={v === null ? '1.5 1.5' : undefined}
                >
                  {cellTitle && <title>{cellTitle(c, r, v)}</title>}
                </rect>
              );
            })}
            <text
              x={dot / 2}
              y={rows * step + 11}
              fontSize={9.5}
              textAnchor="middle"
              fill="var(--rs-fg-3)"
              fontFamily="var(--rs-font-sans)"
            >
              {column.label}
            </text>
          </g>
        ))}
      </svg>
      {/* The values as a list, for screen readers (the squares are a picture of it). */}
      <ul className="sr-only">
        {columns.map((column, c) => (
          <li key={c}>
            {column.label || t('matrix.column', { number: c + 1 })}:{' '}
            {column.cells
              .map((v, r) =>
                cellTitle
                  ? cellTitle(c, r, v)
                  : `${rowLabels?.[r] || t('matrix.row', { number: r + 1 })} ${v === null ? t('matrix.noData') : String(v)}`
              )
              .join('; ')}
          </li>
        ))}
      </ul>
    </figure>
  );
}
