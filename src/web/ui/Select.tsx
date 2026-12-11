import type { ReactNode } from 'react';
import { Select as RSelect } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from './cn.ts';

export interface SelectOption {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  /** Muted text on the right of the option. */
  hint?: ReactNode;
  /** A second, muted line under the label (the option grows to two lines; not shown in the trigger). */
  description?: ReactNode;
  /** Shown before the label, in the list only. */
  icon?: ReactNode;
}

/** Options under a label: the list announces the group by its label. */
export interface SelectOptionGroup {
  label: ReactNode;
  options: SelectOption[];
}

const isGroup = (item: SelectOption | SelectOptionGroup): item is SelectOptionGroup => 'options' in item;

export interface SelectProps {
  value: string | undefined;
  onValueChange: (value: string) => void;
  /** Options, or groups of options (an empty group is left out). */
  options: (SelectOption | SelectOptionGroup)[];
  placeholder?: string;
  /** Accessible name (when there is no visible <label> pointing at `id`). */
  label?: string;
  id?: string;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
  icon?: ReactNode;
  /** Ids of the help or error text of the field (`aria-describedby`). */
  describedBy?: string;
  invalid?: boolean;
  required?: boolean;
  /** The list opened or closed. */
  onOpenChange?: (open: boolean) => void;
}

/** A select on Radix: the trigger is a dark tile, the list a raised menu with a check on the chosen option. */
export function Select({
  value,
  onValueChange,
  options,
  placeholder,
  label,
  id,
  disabled,
  size = 'md',
  className,
  icon,
  describedBy,
  invalid,
  required,
  onOpenChange
}: SelectProps) {
  return (
    <RSelect.Root value={value} onValueChange={onValueChange} disabled={disabled} onOpenChange={onOpenChange}>
      <RSelect.Trigger
        id={id}
        aria-label={label}
        aria-describedby={describedBy}
        aria-invalid={invalid || undefined}
        aria-required={required || undefined}
        className={cn(
          'group inline-flex min-w-0 items-center gap-2 rounded-control border border-line bg-tile pl-2.5 pr-2 text-left font-medium text-fg',
          'transition-colors hover:border-line-strong data-[placeholder]:text-fg-3 disabled:opacity-45',
          size === 'sm' ? 'h-7 text-xs' : 'h-8 text-[12.5px]',
          className
        )}
      >
        {icon && <span className="flex text-fg-3 [&_svg]:size-3.5">{icon}</span>}
        <span className="min-w-0 flex-1 truncate">
          <RSelect.Value placeholder={placeholder} />
        </span>
        <RSelect.Icon className="text-fg-3 transition-transform group-data-[state=open]:rotate-180">
          <ChevronDown className="size-3.5" />
        </RSelect.Icon>
      </RSelect.Trigger>
      <RSelect.Portal>
        <RSelect.Content
          position="popper"
          sideOffset={4}
          className="rs-pop z-50 max-h-(--radix-select-content-available-height) min-w-(--radix-select-trigger-width) overflow-hidden rounded-control border border-line-strong bg-raised shadow-float"
        >
          <RSelect.Viewport className="p-1">
            {options
              .filter(item => !isGroup(item) || item.options.length > 0)
              .map((item, index) =>
                isGroup(item) ? (
                  <RSelect.Group key={`group-${index}`} className={cn(index > 0 && 'mt-1 border-t border-line pt-1')}>
                    <RSelect.Label className="flex items-center gap-1.5 px-2 pt-1 pb-1 text-2xs font-medium text-fg-3">
                      {item.label}
                    </RSelect.Label>
                    {item.options.map(option => (
                      <Item key={option.value} option={option} />
                    ))}
                  </RSelect.Group>
                ) : (
                  <Item key={item.value} option={item} />
                )
              )}
          </RSelect.Viewport>
        </RSelect.Content>
      </RSelect.Portal>
    </RSelect.Root>
  );
}

function Item({ option }: { option: SelectOption }) {
  return (
    <RSelect.Item
      value={option.value}
      disabled={option.disabled}
      // With a second line, the name is the whole visible text (label, description, hint), not the label alone.
      {...(option.description !== undefined ? { 'aria-labelledby': undefined } : {})}
      className={cn(
        'relative flex select-none items-center gap-2 rounded-[6px] pl-7 pr-2 text-xs text-fg-2 outline-none',
        option.description !== undefined ? 'min-h-7 py-1' : 'h-7',
        'data-[highlighted]:bg-tile-hover data-[highlighted]:text-fg data-[disabled]:opacity-40 data-[state=checked]:text-fg'
      )}
    >
      <RSelect.ItemIndicator className="absolute left-2 flex text-fg">
        <Check className="size-3.5" />
      </RSelect.ItemIndicator>
      {option.icon && (
        <span className="flex shrink-0 text-fg-3 [&_svg]:size-3.5" aria-hidden="true">
          {option.icon}
        </span>
      )}
      {option.description !== undefined ? (
        <span className="flex min-w-0 flex-1 flex-col">
          <RSelect.ItemText>{option.label}</RSelect.ItemText>
          <span className="max-w-[420px] truncate text-2xs text-fg-3">{option.description}</span>
        </span>
      ) : (
        <RSelect.ItemText>{option.label}</RSelect.ItemText>
      )}
      {option.hint !== undefined && <span className="ml-auto shrink-0 pl-3 text-2xs text-fg-3">{option.hint}</span>}
    </RSelect.Item>
  );
}
