import type { Diagnostic } from '../../../shared/api.ts';
import { cn } from '../../ui/index.ts';
import { LevelIcon, diagnosticWhere } from '../../app/diagnostics.tsx';

/** One diagnostic as a row: level icon, code, `CHAIN › PROCESS  path`, message and suggestion. */
export function DiagnosticRow({
  diagnostic: d,
  onSelect,
  showFile
}: {
  diagnostic: Diagnostic;
  onSelect?: (d: Diagnostic) => void;
  showFile?: boolean;
}) {
  const where = diagnosticWhere(d);
  const body = (
    <>
      <LevelIcon level={d.level} className="mt-[2px]" />
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
          {where && <span className="text-xs font-medium text-fg">{where}</span>}
          {d.path && <span className="font-mono text-[11px] text-fg-2">{d.path}</span>}
          {showFile && d.fileId && <span className="font-mono text-[11px] text-fg-3">{d.fileId}</span>}
          <span className="ml-auto rounded-[4px] bg-tile-hover px-1.5 font-mono text-[10.5px] leading-4 text-fg-3">
            {d.code}
          </span>
        </div>
        <p className="mt-0.5 text-xs leading-[17px] text-fg-2">{d.message}</p>
        {d.suggestion && <p className="mt-0.5 text-xs leading-[17px] text-fg-3">→ {d.suggestion}</p>}
      </div>
    </>
  );
  const classes = 'flex w-full gap-2.5 px-4 py-2.5 text-left';
  if (!onSelect) return <div className={classes}>{body}</div>;
  return (
    <button
      type="button"
      onClick={() => onSelect(d)}
      className={cn(classes, 'transition-colors hover:bg-tile/70 focus-visible:bg-tile')}
    >
      {body}
    </button>
  );
}

export function DiagnosticList({
  diagnostics,
  onSelect,
  showFile
}: {
  diagnostics: Diagnostic[];
  onSelect?: (d: Diagnostic) => void;
  showFile?: boolean;
}) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {diagnostics.map((d, i) => (
        <li key={`${d.code}:${d.chain}:${d.process}:${d.path}:${i}`}>
          <DiagnosticRow diagnostic={d} onSelect={onSelect} showFile={showFile} />
        </li>
      ))}
    </ul>
  );
}
