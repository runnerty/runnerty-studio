import { CircleAlert, Info, TriangleAlert } from 'lucide-react';
import type { Diagnostic, DiagnosticLevel } from '../../shared/api.ts';
import { cn } from '../ui/index.ts';
import { getT, useLanguage } from '../i18n/index.ts';

/** The name of a diagnostic level in the active language: Error, Warning, Info / Error, Aviso, Info. */
export function levelLabel(level: DiagnosticLevel): string {
  return getT('common')(`level.${level}`);
}

/** The icon of a diagnostic level, coloured, with its accessible name. */
export function LevelIcon({ level, className }: { level: DiagnosticLevel; className?: string }) {
  useLanguage();
  const props = { role: 'img', 'aria-label': levelLabel(level), className: cn('size-3.5 shrink-0', className) };
  if (level === 'error') return <CircleAlert {...props} className={cn(props.className, 'text-error')} />;
  if (level === 'warning') return <TriangleAlert {...props} className={cn(props.className, 'text-warning')} />;
  return <Info {...props} className={cn(props.className, 'text-info')} />;
}

/** `CHAIN › PROCESS` of a diagnostic (the engine's for_each chain ids shown as their plan chain). */
export function diagnosticWhere(d: Diagnostic): string {
  const chain = d.chain?.split('__')[0];
  return [chain, d.process].filter(Boolean).join(' › ');
}

const order: Record<DiagnosticLevel, number> = { error: 0, warning: 1, info: 2 };
export function byLevel(a: Diagnostic, b: Diagnostic): number {
  return order[a.level] - order[b.level];
}
