import type { ReactNode } from 'react';
import { Toast as RToast } from 'radix-ui';
import { create } from 'zustand';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cn } from './cn.ts';
import { useT } from '../i18n/index.ts';

export type ToastTone = 'neutral' | 'success' | 'warning' | 'error';

export interface ToastInput {
  title: string;
  description?: ReactNode;
  tone?: ToastTone;
  /** ms; errors stay until closed by default. */
  duration?: number;
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends ToastInput {
  id: number;
}

interface ToastState {
  items: ToastItem[];
  push: (input: ToastInput) => number;
  dismiss: (id: number) => void;
}

let nextId = 1;

export const useToasts = create<ToastState>(set => ({
  items: [],
  push: input => {
    const id = nextId++;
    set(state => ({ items: [...state.items.slice(-4), { ...input, id }] }));
    return id;
  },
  dismiss: id => set(state => ({ items: state.items.filter(t => t.id !== id) }))
}));

/** Show a toast from anywhere (also outside React). Returns its id. */
export function toast(input: ToastInput): number {
  return useToasts.getState().push(input);
}

const icons: Record<ToastTone, ReactNode> = {
  neutral: <Info className="text-fg-2" />,
  success: <CheckCircle2 className="text-end" />,
  warning: <AlertTriangle className="text-warning" />,
  error: <XCircle className="text-error" />
};

/** Mount once at the root: renders the toasts at the bottom right, announced to screen readers. */
export function Toaster() {
  const items = useToasts(s => s.items);
  const dismiss = useToasts(s => s.dismiss);
  const t = useT('ui');
  return (
    <RToast.Provider swipeDirection="right" label={t('toast.region')}>
      {items.map(item => {
        const tone = item.tone ?? 'neutral';
        return (
          <RToast.Root
            key={item.id}
            type={tone === 'error' ? 'foreground' : 'background'}
            duration={item.duration ?? (tone === 'error' ? 1_000_000 : 4500)}
            onOpenChange={open => !open && dismiss(item.id)}
            className={cn(
              'rs-pop flex w-[360px] items-start gap-2.5 rounded-card border border-line-strong bg-raised p-3 shadow-float',
              'data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[state=closed]:opacity-0'
            )}
          >
            <span className="mt-px flex [&_svg]:size-4">{icons[tone]}</span>
            <div className="min-w-0 flex-1">
              <RToast.Title className="text-xs font-semibold text-fg">{item.title}</RToast.Title>
              {item.description && (
                <RToast.Description className="mt-0.5 text-xs text-fg-2">{item.description}</RToast.Description>
              )}
              {item.action && (
                <RToast.Action altText={item.action.label} asChild>
                  <button
                    type="button"
                    onClick={item.action.onClick}
                    className="mt-2 h-6 rounded-[6px] border border-line-strong bg-tile px-2 text-2xs font-medium text-fg hover:bg-tile-hover"
                  >
                    {item.action.label}
                  </button>
                </RToast.Action>
              )}
            </div>
            <RToast.Close
              aria-label={t('toast.dismiss')}
              className="flex size-5 items-center justify-center rounded-[5px] text-fg-3 hover:bg-tile hover:text-fg"
            >
              <X className="size-3.5" />
            </RToast.Close>
          </RToast.Root>
        );
      })}
      <RToast.Viewport
        label={t('toast.viewport', { hotkey: '{hotkey}' })}
        className="fixed bottom-4 right-4 z-[60] flex max-h-screen flex-col gap-2 outline-none"
      />
    </RToast.Provider>
  );
}
