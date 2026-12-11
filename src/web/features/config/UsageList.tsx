import type { ConfigUsage } from '../../../shared/model/index.ts';
import { paths } from '../../app/router.ts';
import { cn } from '../../ui/index.ts';
import { useT } from '../../i18n/index.ts';

/**
 * Where a declaration is used, grouped by chain (and by file for the config's defaults and the tests). A use in a
 * chain links to that chain with the process selected; a use in the config's defaults goes to that section.
 */
export function UsageList({
  uses,
  configFile,
  onConfigPath,
  className
}: {
  uses: ConfigUsage[];
  configFile: string;
  /** A use in the config itself (defaults): open that place of the Config page. */
  onConfigPath?: (path: string) => void;
  className?: string;
}) {
  const t = useT('config');
  const groups = new Map<string, ConfigUsage[]>();
  for (const use of uses) {
    const key = use.chain ? `chain:${use.chain}` : `file:${use.fileId}`;
    groups.set(key, [...(groups.get(key) ?? []), use]);
  }
  return (
    <ul className={cn('flex flex-col gap-2', className)}>
      {[...groups.entries()].map(([key, list]) => {
        const first = list[0];
        const chain = first.chain;
        return (
          <li key={key} className="rounded-control border border-line bg-tile/60">
            <div className="flex items-center gap-2 border-b border-line px-2.5 py-1.5">
              {chain ? (
                <a href={paths.chain(chain)} className="font-mono text-[11.5px] font-medium text-fg hover:underline">
                  {chain}
                </a>
              ) : (
                <span className="font-mono text-[11.5px] font-medium text-fg">{first.fileId}</span>
              )}
              <span className="ml-auto text-2xs text-fg-3">{t('usage.uses', { count: list.length })}</span>
            </div>
            <ul className="flex flex-col py-1">
              {list.map((use, index) => {
                const label = use.process ?? (chain ? t('usage.chain') : use.what.split('.')[0]);
                const body = (
                  <>
                    <span className="min-w-0 truncate font-mono text-[11px] text-fg-2">{label}</span>
                    <span className="min-w-0 flex-1 truncate text-2xs text-fg-3">{use.what}</span>
                    <span className="tabular text-2xs text-fg-3">:{use.line}</span>
                  </>
                );
                const classes = 'flex w-full min-w-0 items-baseline gap-2 px-2.5 py-1 text-left';
                return (
                  <li key={index}>
                    {chain ? (
                      <a
                        href={paths.chain(chain, use.process ? { process: use.process } : undefined)}
                        className={cn(classes, 'hover:bg-tile-hover')}
                      >
                        {body}
                      </a>
                    ) : use.fileId === configFile && onConfigPath ? (
                      <button
                        type="button"
                        className={cn(classes, 'hover:bg-tile-hover')}
                        onClick={() => onConfigPath(use.what)}
                      >
                        {body}
                      </button>
                    ) : (
                      <div className={classes}>{body}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}
