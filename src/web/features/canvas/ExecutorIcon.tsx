import type { CSSProperties, HTMLAttributes, Ref } from 'react';
import { cn } from '../../ui/index.ts';
import { executorBrand } from './brands.ts';
import { EXECUTOR_COLOR, EXECUTOR_ICON, executorKind } from './executors.ts';

export interface ExecutorIconProps extends HTMLAttributes<HTMLSpanElement> {
  /** The module type of the executor (`@runnerty-executor-mysql`). */
  type: string | null | undefined;
  /** The id of the executor, used when it has no type. */
  id?: string;
  /** Without the tinted box: only the glyph, in its colour (lists). */
  plain?: boolean;
  ref?: Ref<HTMLSpanElement>;
}

/**
 * The icon of an executor: the logo of its technology when it has one (MySQL, PostgreSQL, Redis…), else the icon
 * of its kind (a terminal, a database, a globe…), in its colour. Decorative unless the caller gives it a role and a
 * label.
 */
export function ExecutorIcon({ type, id, plain, className, style, ...rest }: ExecutorIconProps) {
  const kind = executorKind(type, id);
  const brand = executorBrand(type, id);
  const Icon = EXECUTOR_ICON[kind];
  // A brand has a colour per theme: the stylesheet picks one (canvas.css, `.is-brand`).
  const colour = brand
    ? { '--rs-brand-dark': brand.dark, '--rs-brand-light': brand.light }
    : plain
      ? { color: EXECUTOR_COLOR[kind] }
      : { '--rs-exec': EXECUTOR_COLOR[kind] };
  return (
    <span
      {...rest}
      data-brand={brand?.slug}
      className={cn(plain ? 'rs-outline-icon' : 'rs-exec-icon', brand && 'is-brand', className)}
      style={{ ...(colour as CSSProperties), ...style }}
    >
      {brand ? (
        <svg viewBox={brand.viewBox} fill="currentColor" aria-hidden="true">
          <path d={brand.path} />
        </svg>
      ) : (
        <Icon />
      )}
    </span>
  );
}
