import type { ComponentProps, ReactNode } from 'react';
import { useId } from 'react';
import { Checkbox as RCheckbox, Switch as RSwitch } from 'radix-ui';
import { Check, Minus } from 'lucide-react';
import { cn } from './cn.ts';
import { InfoTip } from './InfoTip.tsx';

const control = cn(
  'w-full rounded-control border border-line bg-tile text-[12.5px] text-fg transition-colors',
  'hover:border-line-strong focus-visible:border-line-focus disabled:opacity-45 aria-[invalid=true]:border-error'
);

export interface InputProps extends Omit<ComponentProps<'input'>, 'size'> {
  icon?: ReactNode;
  /** Right side inside the field (a shortcut, a unit). */
  trailing?: ReactNode;
  size?: 'sm' | 'md';
  mono?: boolean;
}

export function Input({ icon, trailing, size = 'md', mono, className, ...rest }: InputProps) {
  return (
    <div className={cn('relative flex items-center', className)}>
      {icon && <span className="pointer-events-none absolute left-2.5 flex text-fg-3 [&_svg]:size-3.5">{icon}</span>}
      <input
        className={cn(
          control,
          size === 'sm' ? 'h-7' : 'h-8',
          icon ? 'pl-8' : 'pl-2.5',
          trailing ? 'pr-10' : 'pr-2.5',
          mono && 'font-mono text-xs'
        )}
        {...rest}
      />
      {trailing && <span className="absolute right-2 flex items-center">{trailing}</span>}
    </div>
  );
}

export function Textarea({ className, mono, ...rest }: ComponentProps<'textarea'> & { mono?: boolean }) {
  return (
    <textarea
      className={cn(control, 'min-h-20 resize-y px-2.5 py-2 leading-5', mono && 'font-mono text-xs', className)}
      {...rest}
    />
  );
}

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Renders the control, given the ids to wire. */
  children: (ids: { id: string; describedBy?: string; invalid: boolean }) => ReactNode;
  className?: string;
}

/**
 * A label, a control and its error or hint, wired for screen readers. An error is always shown under the control;
 * a hint stays behind an ⓘ next to the label (screen readers still get it as the description of the control).
 */
export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="text-xs font-medium text-fg-2">
          {label}
        </label>
        {hint && !error && <InfoTip about={label}>{hint}</InfoTip>}
      </div>
      {children({ id, describedBy: note ? `${id}-note` : undefined, invalid: Boolean(error) })}
      {note && (
        <p id={`${id}-note`} className={cn('text-2xs', error ? 'text-error' : 'sr-only')}>
          {note}
        </p>
      )}
    </div>
  );
}

export function Switch({ className, label, ...rest }: ComponentProps<typeof RSwitch.Root> & { label?: ReactNode }) {
  const id = useId();
  const sw = (
    <RSwitch.Root
      id={id}
      className={cn(
        'relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border border-line-control bg-tile-hover transition-colors',
        'data-[state=checked]:border-accent-line data-[state=checked]:bg-accent disabled:opacity-45',
        className
      )}
      {...rest}
    >
      <RSwitch.Thumb className="block size-3 translate-x-[2px] rounded-full bg-fg-2 transition-transform duration-(--rs-fast) data-[state=checked]:translate-x-[15px] data-[state=checked]:bg-accent-fg" />
    </RSwitch.Root>
  );
  if (!label) return sw;
  return (
    <span className="inline-flex items-center gap-2">
      {sw}
      <label htmlFor={id} className="text-xs text-fg-2">
        {label}
      </label>
    </span>
  );
}

export function Checkbox({ className, label, ...rest }: ComponentProps<typeof RCheckbox.Root> & { label?: ReactNode }) {
  const id = useId();
  const box = (
    <RCheckbox.Root
      id={id}
      className={cn(
        'flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-line-control bg-tile transition-colors',
        'data-[state=checked]:border-accent-line data-[state=checked]:bg-accent data-[state=indeterminate]:bg-tile-hover disabled:opacity-45',
        className
      )}
      {...rest}
    >
      <RCheckbox.Indicator className="text-accent-fg data-[state=indeterminate]:text-fg">
        {rest.checked === 'indeterminate' ? (
          <Minus className="size-3" strokeWidth={3} />
        ) : (
          <Check className="size-3" strokeWidth={3} />
        )}
      </RCheckbox.Indicator>
    </RCheckbox.Root>
  );
  if (!label) return box;
  return (
    <span className="inline-flex items-center gap-2">
      {box}
      <label htmlFor={id} className="text-xs text-fg-2">
        {label}
      </label>
    </span>
  );
}
