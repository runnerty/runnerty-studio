import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight, Copy, Repeat } from 'lucide-react';
import type { ForEachRunState, ProcessRunState, RowRunState, RunSnapshot, ServerParams } from '../../../shared/api.ts';
import type { ChainGraph } from '../../../shared/model/index.ts';
import { Badge, IconButton, StatusDot, Tooltip, cn, toast } from '../../ui/index.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { getT, serverReason, useT } from '../../i18n/index.ts';
import {
  attempts,
  chainStatusDot,
  clock,
  copyText,
  durationOf,
  isActive,
  processStatusLabel,
  rowStatusLabel,
  rowsDone
} from './model.ts';
import { useNow } from './RunHeader.tsx';
import { isContainer } from './overlay.ts';

const GRID =
  'grid grid-cols-[16px_minmax(170px,1.3fr)_88px_64px_72px_76px_minmax(160px,2.2fr)] items-center gap-x-3 px-3';

/**
 * The words of a reason of the server: a token (`until`, `force_process`, `expect`, `when`), a sentence of the
 * Studio with its code (`reasonCode`, translated), or the engine's own words (shown as they are).
 */
export function reasonText(reason: string | ReasonFields | undefined): string | undefined {
  const item = typeof reason === 'string' ? { reason } : reason;
  const text = item?.reason;
  if (!text) return undefined;
  const t = getT('run');
  if (text === 'until') return t('reason.until');
  if (text === 'force_process' || text === 'forceProcess') return t('reason.forceProcess');
  if (text === 'expect') return t('reason.expect');
  if (text === 'when') return t('reason.when');
  return serverReason('run', item);
}

interface ReasonFields {
  reason?: string;
  reasonCode?: string;
  reasonParams?: ServerParams;
}

type Item =
  | { kind: 'process'; id: string; state: ProcessRunState }
  | { kind: 'forEach'; id: string; state: ForEachRunState; container: boolean };

/** Main processes and for_each groups in the order of the chain file (as the graph has them). */
function itemsOf(run: RunSnapshot, graph: ChainGraph | null): Item[] {
  const byId = new Map<string, Item>();
  for (const state of run.processes) byId.set(state.id, { kind: 'process', id: state.id, state });
  for (const state of run.forEach) {
    byId.set(state.id, { kind: 'forEach', id: state.id, state, container: isContainer(state, graph) });
  }
  const items: Item[] = [];
  for (const node of graph?.nodes ?? []) {
    const top = (node.kind === 'process' && !node.parent) || node.kind === 'container';
    const item = top ? byId.get(node.key) : undefined;
    if (item) {
      items.push(item);
      byId.delete(node.key);
    }
  }
  return [...items, ...byId.values()];
}

function namesOf(graph: ChainGraph | null): Map<string, string> {
  const names = new Map<string, string>();
  for (const node of graph?.nodes ?? []) if (node.kind !== 'start' && node.name) names.set(node.key, node.name);
  return names;
}

export interface ProcessesViewProps {
  run: RunSnapshot;
  chainId: string;
  graph: ChainGraph | null;
  className?: string;
}

/** One row per process in file order; for_each as a group with its rows. Clicking a process selects its node. */
export function ProcessesView({ run, chainId, graph, className }: ProcessesViewProps) {
  const t = useT('run');
  const items = useMemo(() => itemsOf(run, graph), [run, graph]);
  const names = useMemo(() => namesOf(graph), [graph]);
  const now = useNow(isActive(run));
  const select = (key: string) => useEditorSelection.getState().select(chainId, { kind: 'node', key });
  return (
    <div role="table" aria-label={t('processes.label')} className={cn('min-w-[760px] text-xs', className)}>
      <div
        role="row"
        className={cn(GRID, 'sticky top-0 z-10 h-7 border-b border-line bg-card text-2xs font-medium text-fg-3')}
      >
        <span role="columnheader">
          <span className="sr-only">{t('col.details')}</span>
        </span>
        <span role="columnheader">{t('col.process')}</span>
        <span role="columnheader">{t('col.status')}</span>
        <span role="columnheader">{t('col.retries')}</span>
        <span role="columnheader">{t('col.started')}</span>
        <span role="columnheader">{t('col.duration')}</span>
        <span role="columnheader">{t('col.reason')}</span>
      </div>
      {items.length === 0 && <p className="px-3 py-4 text-fg-3">{t('processes.none')}</p>}
      {items.map(item =>
        item.kind === 'process' ? (
          <ProcessRow
            key={item.id}
            state={item.state}
            label={item.id}
            name={names.get(item.id)}
            now={now}
            onSelect={() => select(item.id)}
          />
        ) : (
          <ForEachGroup
            key={item.id}
            item={item.state}
            container={item.container}
            name={names.get(item.id)}
            now={now}
            names={names}
            onSelect={select}
          />
        )
      )}
    </div>
  );
}

/** A row's whole line opens it on click; this button (its name) opens it from the keyboard. */
const ROW = 'h-8 cursor-pointer hover:bg-tile/70 has-[button:focus-visible]:bg-tile';

/**
 * The expand control of a row: the row's name as a button with `aria-expanded` (a row of a table cannot carry it).
 * The click reaches the row, which toggles; the button only gives the keyboard and screen readers a control.
 */
function Toggle({ open, className, children }: { open: boolean; className?: string; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={open} className={cn('min-w-0 rounded-[3px] text-left', className)}>
      {children}
    </button>
  );
}

function Chevron({ open, hidden }: { open: boolean; hidden?: boolean }) {
  return (
    <ChevronRight
      aria-hidden="true"
      className={cn('size-3.5 text-fg-3 transition-transform', open && 'rotate-90', hidden && 'invisible')}
    />
  );
}

function ReasonCell({ status, reason }: { status: string; reason?: ReasonFields }) {
  const text = reasonText(reason);
  if (!text) return <span className="text-fg-3">—</span>;
  return (
    <span
      className={cn('truncate', status === 'unknown' || status === 'error' ? 'text-fg-2' : 'text-fg-3')}
      title={text}
    >
      {text}
    </span>
  );
}

function ProcessRow({
  state,
  label,
  name,
  now,
  depth = 0,
  onSelect
}: {
  state: ProcessRunState;
  label: string;
  name?: string;
  now: number;
  depth?: number;
  onSelect: () => void;
}) {
  const [open, setOpen] = useState(false);
  const tries = attempts(state);
  return (
    <div role="rowgroup" className="border-b border-line last:border-b-0">
      <div
        role="row"
        onClick={() => {
          setOpen(o => !o);
          onSelect();
        }}
        className={cn(GRID, ROW)}
      >
        <span role="cell">{depth === 0 && <Chevron open={open} />}</span>
        <span role="cell" className="flex min-w-0 items-center gap-2" style={{ paddingLeft: depth * 16 }}>
          {depth > 0 && <Chevron open={open} />}
          <StatusDot status={state.status} label={null} />
          <Toggle open={open} className="truncate font-mono text-[11.5px] text-fg">
            {label}
          </Toggle>
          {name && <span className="truncate text-2xs text-fg-3">{name}</span>}
        </span>
        <span role="cell" className="truncate text-fg-2">
          {processStatusLabel(state.status)}
        </span>
        <span role="cell" className="tabular text-fg-3">
          {tries ?? '—'}
        </span>
        <span role="cell" className="tabular text-fg-3">
          {state.startedAt ? clock(state.startedAt) : '—'}
        </span>
        <span role="cell" className="tabular text-fg-3">
          {(state.endedAt || moving(state.status) ? durationOf(state.startedAt, state.endedAt, now) : undefined) ?? '—'}
        </span>
        <span role="cell" className="min-w-0 flex">
          <ReasonCell status={state.status} reason={state} />
        </span>
      </div>
      {open && <ProcessDetails state={state} indent={depth * 16} />}
    </div>
  );
}

/** Only a state that is still going has a duration up to now; without an end time otherwise it is not known. */
const moving = (status: string) => status === 'running' || status === 'retrying';

const TRUNCATED = /\n… \((\d+) more characters not shown\)$/;

function OutputBlock({ title, text, tone }: { title: string; text: string; tone?: 'error' }) {
  const t = useT('run');
  const cut = TRUNCATED.exec(text);
  const body = cut ? text.slice(0, cut.index) : text;
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-2 text-2xs font-medium text-fg-3">
        {title}
        {cut && <Badge tone="warning">{t('details.truncated', { count: Number(cut[1]) })}</Badge>}
      </div>
      <pre
        className={cn(
          'max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-control border border-line bg-canvas px-2.5 py-2 font-mono text-[11px] leading-[16px]',
          tone === 'error' ? 'text-error-text' : 'text-fg-2'
        )}
      >
        {body}
      </pre>
    </div>
  );
}

function ProcessDetails({ state, indent }: { state: ProcessRunState; indent: number }) {
  const t = useT('run');
  const outputs = state.outputs ? Object.entries(state.outputs) : [];
  const sections: ReactNode[] = [];
  const reason = reasonText(state);
  if (reason) {
    sections.push(
      <p key="reason" className="text-xs text-fg-2">
        {t.rich('details.why', { reason, label: text => <span className="text-fg-3">{text}</span> })}
      </p>
    );
  }
  if (state.msgOutput !== undefined) {
    sections.push(<OutputBlock key="msg" title={t('details.output')} text={state.msgOutput} />);
  }
  if (state.errOutput !== undefined) {
    sections.push(<OutputBlock key="err" title={t('details.errOutput')} text={state.errOutput} tone="error" />);
  }
  if (outputs.length) {
    sections.push(
      <div key="outputs">
        <div className="mb-1 text-2xs font-medium text-fg-3">{t('details.outputs')}</div>
        <table className="w-full max-w-2xl text-xs">
          <tbody>
            {outputs.map(([key, value]) => (
              <tr key={key} className="border-b border-line last:border-b-0">
                <td className="w-48 py-1 pr-3 align-top font-mono text-[11px] text-fg-3">{key}</td>
                <td className="py-1 font-mono text-[11px] break-all text-fg">{JSON.stringify(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (state.files?.length) {
    sections.push(
      <div key="files">
        <div className="mb-1 text-2xs font-medium text-fg-3">{t('details.files')}</div>
        <ul className="flex max-w-3xl flex-col">
          {state.files.map(file => (
            <li key={file.name} className="flex items-center gap-3 border-b border-line py-1 last:border-b-0">
              <span className="w-40 shrink-0 truncate font-mono text-[11px] text-fg-3">{file.name}</span>
              <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-fg" title={file.path}>
                {file.path}
              </span>
              <IconButton
                size="sm"
                className="size-6"
                label={t('details.copyPath', { name: file.name })}
                icon={<Copy />}
                onClick={() =>
                  void copyText(file.path).then(ok =>
                    toast({ tone: ok ? 'success' : 'error', title: ok ? t('details.pathCopied') : t('copyFailed') })
                  )
                }
              />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3 bg-canvas/40 py-3 pr-3" style={{ paddingLeft: 40 + indent }}>
      {sections.length ? sections : <p className="text-xs text-fg-3">{t('details.none')}</p>}
    </div>
  );
}

function ForEachGroup({
  item,
  container,
  name,
  names,
  now,
  onSelect
}: {
  item: ForEachRunState;
  container: boolean;
  name?: string;
  names: Map<string, string>;
  now: number;
  onSelect: (key: string) => void;
}) {
  const t = useT('run');
  const [open, setOpen] = useState(false);
  const toggle = () => {
    setOpen(o => !o);
    onSelect(item.id);
  };
  const starts = item.rows.map(r => r.startedAt).filter((v): v is string => Boolean(v));
  const ends = item.rows.map(r => r.endedAt).filter((v): v is string => Boolean(v));
  const startedAt = starts.length ? [...starts].sort()[0] : undefined;
  const over = item.rows.length > 0 && ends.length === item.rows.length && item.status !== 'running';
  const endedAt = over ? [...ends].sort()[ends.length - 1] : undefined;
  return (
    <div role="rowgroup" className="border-b border-line last:border-b-0">
      <div role="row" onClick={toggle} className={cn(GRID, ROW)}>
        <span role="cell">
          <Chevron open={open} />
        </span>
        <span role="cell" className="flex min-w-0 items-center gap-2">
          <StatusDot status={item.status} label={null} />
          <Toggle open={open} className="truncate font-mono text-[11.5px] text-fg">
            {item.id}
          </Toggle>
          <Badge tone="info" icon={<Repeat />} className="h-4 px-1 text-[10px]">
            for_each
          </Badge>
          <span className="tabular shrink-0 text-2xs text-fg-2">{rowsDone(item)}</span>
          {item.failed > 0 && (
            <span className="tabular shrink-0 text-2xs text-error">{t('rows.failed', { count: item.failed })}</span>
          )}
          {name && <span className="truncate text-2xs text-fg-3">{name}</span>}
        </span>
        <span role="cell" className="truncate text-fg-2">
          {processStatusLabel(item.status)}
        </span>
        <span role="cell" className="text-fg-3">
          —
        </span>
        <span role="cell" className="tabular text-fg-3">
          {startedAt ? clock(startedAt) : '—'}
        </span>
        <span role="cell" className="tabular text-fg-3">
          {(endedAt || item.status === 'running' ? durationOf(startedAt, endedAt, now) : undefined) ?? '—'}
        </span>
        <span role="cell" className="flex min-w-0">
          <ReasonCell status={item.status} reason={item} />
        </span>
      </div>
      {open && (
        <div className="bg-canvas/40">
          {item.rows.length === 0 ? (
            <p className="py-2.5 pr-3 pl-10 text-xs text-fg-3">
              {item.reason ? reasonText(item) : t('forEach.noRows')}
            </p>
          ) : (
            item.rows.map((row, i) => (
              <RowLine
                key={`${row.index ?? 'x'}-${row.key ?? i}`}
                row={row}
                item={item}
                container={container}
                names={names}
                now={now}
                onSelect={onSelect}
              />
            ))
          )}
        </div>
      )}
    </div>
  );
}

function RowLine({
  row,
  item,
  container,
  names,
  now,
  onSelect
}: {
  row: RowRunState;
  item: ForEachRunState;
  container: boolean;
  names: Map<string, string>;
  now: number;
  onSelect: (key: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const keyOf = (processId: string) => (container ? `${item.id}/${processId}` : item.id);
  return (
    <div role="rowgroup" className="border-t border-line">
      <div role="row" onClick={() => setOpen(o => !o)} className={cn(GRID, ROW)}>
        <span role="cell" />
        <span role="cell" className="flex min-w-0 items-center gap-2 pl-4">
          <Chevron open={open} />
          <StatusDot status={chainStatusDot(row.status)} label={null} />
          <Toggle open={open} className="tabular shrink-0 text-fg-3">
            #{row.index === null ? '?' : row.index + 1}
          </Toggle>
          {row.key !== undefined && (
            <span className="truncate font-mono text-[11px] text-fg" title={`item_key ${row.key}`}>
              {row.key}
            </span>
          )}
          <span className="flex shrink-0 items-center gap-1 pl-1">
            {row.processes.map(process => (
              <Tooltip key={process.id} content={`${process.id}: ${processStatusLabel(process.status)}`}>
                <span className="flex">
                  <StatusDot
                    status={process.status}
                    size="xs"
                    label={`${process.id}: ${processStatusLabel(process.status)}`}
                  />
                </span>
              </Tooltip>
            ))}
          </span>
        </span>
        <span role="cell" className="truncate text-fg-2">
          {rowStatusLabel(row.status)}
        </span>
        <span role="cell" className="text-fg-3">
          —
        </span>
        <span role="cell" className="tabular text-fg-3">
          {row.startedAt ? clock(row.startedAt) : '—'}
        </span>
        <span role="cell" className="tabular text-fg-3">
          {(row.endedAt || row.status === 'running' ? durationOf(row.startedAt, row.endedAt, now) : undefined) ?? '—'}
        </span>
        <span role="cell" className="flex min-w-0">
          <ReasonCell status={row.status} reason={row} />
        </span>
      </div>
      {open &&
        row.processes.map(process => (
          <ProcessRow
            key={process.id}
            state={process}
            label={process.id}
            name={names.get(keyOf(process.id))}
            now={now}
            depth={2}
            onSelect={() => onSelect(keyOf(process.id))}
          />
        ))}
    </div>
  );
}
