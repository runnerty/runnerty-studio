import { useRef } from 'react';
import type { ReactNode } from 'react';
import { Dialog as RDialog } from 'radix-ui';
import { X } from 'lucide-react';
import { EditorView } from '@codemirror/view';
import { cn } from './cn.ts';
import { useT } from '../i18n/index.ts';

export interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: ReactNode;
  description?: ReactNode;
  /** Buttons at the bottom right; the primary one last. */
  footer?: ReactNode;
  children?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Hide the close button (for a choice the user has to make). */
  hideClose?: boolean;
  icon?: ReactNode;
  tone?: 'neutral' | 'error' | 'warning';
  /**
   * The body has only text (no control) and may be taller than the dialog: it takes a Tab stop, so the keyboard can
   * scroll it.
   */
  readOnlyBody?: boolean;
}

const widths = { sm: 'w-[400px]', md: 'w-[520px]', lg: 'w-[720px]' };

/**
 * A modal dialog on Radix: focus is trapped, Escape closes, the title names it. Closed, the focus goes back to
 * what had it when it opened (the dialogs are opened from code, so Radix has no trigger to return it to).
 */
export function Dialog({
  open,
  onOpenChange,
  title,
  description,
  footer,
  children,
  size = 'md',
  hideClose,
  readOnlyBody,
  icon,
  tone = 'neutral'
}: DialogProps) {
  const opener = useRef<HTMLElement | null>(null);
  const t = useT('ui');
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="rs-fade fixed inset-0 z-40 bg-overlay backdrop-blur-[2px]" />
        <RDialog.Content
          className={cn(
            'rs-pop fixed left-1/2 top-[14vh] z-50 flex max-h-[76vh] max-w-[calc(100vw-32px)] -translate-x-1/2 flex-col',
            'rounded-card border border-line-strong bg-card shadow-float',
            widths[size]
          )}
          {...(description ? {} : { 'aria-describedby': undefined })}
          // Escape in a code editor is the first half of leaving it (Escape, then Tab): it does not close the dialog.
          onEscapeKeyDown={event => {
            const target = event.target instanceof Element ? event.target : null;
            const editor = target?.closest<HTMLElement>('.cm-editor');
            if (!editor) return;
            // Keeping the dialog open marks the key as handled, so the editor would not see it: start its
            // "Tab leaves" mode here (for 2 seconds, as Escape does by itself).
            event.preventDefault();
            EditorView.findFromDOM(editor)?.setTabFocusMode(2000);
          }}
          onOpenAutoFocus={() => {
            const active = document.activeElement;
            opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
          }}
          onCloseAutoFocus={event => {
            const back = opener.current;
            opener.current = null;
            if (back?.isConnected) {
              event.preventDefault();
              back.focus({ preventScroll: true });
            }
          }}
        >
          <div className="flex items-start gap-3 px-5 pt-4 pb-3">
            {icon && (
              <div
                className={cn(
                  'mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control border border-line bg-tile [&_svg]:size-4',
                  tone === 'error' ? 'text-error' : tone === 'warning' ? 'text-warning' : 'text-fg-2'
                )}
              >
                {icon}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <RDialog.Title className="text-sm font-semibold text-fg">{title}</RDialog.Title>
              {description && (
                <RDialog.Description className="mt-1 text-xs text-fg-3">{description}</RDialog.Description>
              )}
            </div>
            {!hideClose && (
              <RDialog.Close
                aria-label={t('dialog.close')}
                className="-mr-1.5 flex size-7 items-center justify-center rounded-control text-fg-3 hover:bg-tile hover:text-fg"
              >
                <X className="size-4" />
              </RDialog.Close>
            )}
          </div>
          {children && (
            <div className="min-h-0 overflow-auto px-5 pb-4" tabIndex={readOnlyBody ? 0 : undefined}>
              {children}
            </div>
          )}
          {footer && <div className="flex items-center justify-end gap-2 border-t border-line px-5 py-3">{footer}</div>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}
