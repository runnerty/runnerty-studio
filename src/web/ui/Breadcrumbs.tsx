import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from './cn.ts';
import { useT } from '../i18n/index.ts';

export interface Crumb {
  label: ReactNode;
  /** In-app path; the router handles clicks on same-origin links. The last crumb is the current page. */
  href?: string;
  mono?: boolean;
}

export function Breadcrumbs({ items, className }: { items: Crumb[]; className?: string }) {
  const t = useT('ui');
  return (
    <nav aria-label={t('breadcrumbs.label')} className={cn('min-w-0', className)}>
      <ol className="flex min-w-0 items-center gap-1.5 text-xs">
        {items.map((item, i) => {
          const last = i === items.length - 1;
          return (
            <Fragment key={i}>
              {i > 0 && (
                <li aria-hidden="true" className="flex text-fg-4">
                  <ChevronRight className="size-3.5" />
                </li>
              )}
              <li className={cn('min-w-0 truncate', item.mono && 'font-mono text-[11.5px]')}>
                {last || !item.href ? (
                  <span aria-current={last ? 'page' : undefined} className={last ? 'font-medium text-fg' : 'text-fg-3'}>
                    {item.label}
                  </span>
                ) : (
                  <a href={item.href} className="rounded-[4px] text-fg-3 transition-colors hover:text-fg">
                    {item.label}
                  </a>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}
