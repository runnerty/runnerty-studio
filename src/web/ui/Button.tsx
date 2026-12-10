import type { ComponentProps, ReactNode } from 'react';
import { Slot } from 'radix-ui';
import { cn } from './cn.ts';
import { Spinner } from './Spinner.tsx';

export type ButtonVariant = 'ghost' | 'primary' | 'danger' | 'subtle';
export type ButtonSize = 'sm' | 'md' | 'lg';

const variants: Record<ButtonVariant, string> = {
  // A dark tile with a hairline: the toolbar buttons of the reference
  ghost:
    'bg-tile text-fg border border-line hover:bg-tile-hover hover:border-line-strong active:bg-tile data-[state=open]:bg-tile-hover',
  // The ONE saturated action of a screen
  primary:
    'bg-accent text-accent-fg border border-accent-line shadow-[inset_0_1px_0_rgba(255,255,255,0.2),0_1px_12px_-2px_rgba(47,107,255,0.55)] hover:bg-accent-hover active:bg-accent-press',
  danger:
    'bg-error-soft text-error border border-[color-mix(in_srgb,var(--rs-error)_35%,transparent)] hover:bg-[color-mix(in_srgb,var(--rs-error)_20%,transparent)]',
  // No surface until hovered: for dense toolbars and rows
  subtle: 'bg-transparent text-fg-2 border border-transparent hover:bg-tile hover:text-fg data-[state=open]:bg-tile'
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-7 px-2.5 gap-1.5 text-xs [&_svg]:size-3.5',
  md: 'h-8 px-3 gap-2 text-[12.5px] [&_svg]:size-4',
  lg: 'h-9 px-4 gap-2 text-sm [&_svg]:size-4'
};

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Icon before the label (a lucide icon element). */
  icon?: ReactNode;
  /** Icon after the label (a chevron, a shortcut). */
  trailing?: ReactNode;
  loading?: boolean;
  /** Render the child element instead of a button (a link that looks like a button). */
  asChild?: boolean;
}

export function Button({
  variant = 'ghost',
  size = 'md',
  icon,
  trailing,
  loading,
  asChild,
  className,
  children,
  disabled,
  type,
  ...rest
}: ButtonProps) {
  const classes = cn(
    'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-control font-medium',
    'transition-[background-color,border-color,color,box-shadow] duration-(--rs-fast) ease-studio',
    'disabled:pointer-events-none disabled:opacity-45 [&_svg]:shrink-0',
    variants[variant],
    sizes[size],
    className
  );
  if (asChild) {
    return (
      <Slot.Root className={classes} {...rest}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? 'button'}
      className={classes}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <Spinner /> : icon}
      {children}
      {trailing}
    </button>
  );
}

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children'> {
  /** Accessible name: icon buttons have no visible text. */
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
}

const iconSizes: Record<ButtonSize, string> = {
  sm: 'size-7 [&_svg]:size-3.5',
  md: 'size-8 [&_svg]:size-4',
  lg: 'size-9 [&_svg]:size-4'
};

export function IconButton({
  label,
  icon,
  variant = 'subtle',
  size = 'md',
  className,
  type,
  ...rest
}: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-control transition-colors duration-(--rs-fast)',
        'disabled:pointer-events-none disabled:opacity-40',
        variants[variant],
        iconSizes[size],
        className
      )}
      {...rest}
    >
      {icon}
    </button>
  );
}
