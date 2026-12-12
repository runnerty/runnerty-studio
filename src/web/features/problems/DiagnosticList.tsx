import type { ReactNode } from 'react';
import type { Diagnostic } from '../../../shared/api.ts';
import type { QuickFix } from '../../../shared/model/index.ts';
import { EngineText, cn } from '../../ui/index.ts';
import { LevelIcon, diagnosticWhere } from '../../app/diagnostics.tsx';
import { QuickFixButtons } from './quickfix.tsx';

/** One diagnostic as a row: level icon, code, `CHAIN › PROCESS  path`, message and suggestion; its fixes below. */
export function DiagnosticRow({
  diagnostic: d,
  onSelect,
  showFile,
  fixes = true,
  knownFixes,
  extra
}: {
  diagnostic: Diagnostic;
  onSelect?: (d: Diagnostic) => void;
  showFile?: boolean;
  /** Show its quick fixes ("Fix: …"). */
  fixes?: boolean;
  /** Its fixes, when the caller already has them. */
  knownFixes?: QuickFix[];
  /** More after the fixes (a chip, a link). */
  extra?: ReactNode;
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
        <p className="mt-0.5 text-xs leading-[17px] text-fg-2">
          <EngineText text={d.message} />
        </p>
        {d.suggestion && (
          <p className="mt-0.5 text-xs leading-[17px] text-fg-3">
            → <EngineText text={d.suggestion} />
          </p>
        )}
      </div>
    </>
  );
  const classes = 'flex w-full gap-2.5 px-4 py-2.5 text-left';
  const main = !onSelect ? (
    <div className={classes}>{body}</div>
  ) : (
    <button
      type="button"
      onClick={() => onSelect(d)}
      className={cn(classes, 'transition-colors hover:bg-tile/70 focus-visible:bg-tile')}
    >
      {body}
    </button>
  );
  if (!extra && (!fixes || (knownFixes && knownFixes.length === 0))) return main;
  return (
    <div className="flex flex-col">
      {main}
      <div className="-mt-1 flex flex-wrap items-center gap-1.5 pr-4 pb-2.5 pl-[42px] empty:hidden">
        {fixes && <QuickFixButtons diagnostic={d} fixes={knownFixes} />}
        {extra}
      </div>
    </div>
  );
}

export function DiagnosticList({
  diagnostics,
  onSelect,
  showFile,
  fixes = true,
  fixesOf
}: {
  diagnostics: Diagnostic[];
  onSelect?: (d: Diagnostic) => void;
  showFile?: boolean;
  /** Show the quick fixes of each one (default). */
  fixes?: boolean;
  /** The fixes of each one, when the caller already has them. */
  fixesOf?: (d: Diagnostic) => QuickFix[];
}) {
  return (
    <ul className="flex flex-col divide-y divide-line">
      {diagnostics.map((d, i) => (
        <li key={`${d.code}:${d.chain}:${d.process}:${d.path}:${i}`}>
          <DiagnosticRow
            diagnostic={d}
            onSelect={onSelect}
            showFile={showFile}
            fixes={fixes}
            knownFixes={fixesOf?.(d)}
          />
        </li>
      ))}
    </ul>
  );
}
