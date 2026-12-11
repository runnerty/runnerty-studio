import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Popover } from 'radix-ui';
import type { ExprItem, ExprUse } from '../../../shared/api.ts';
import { api, errorMessage } from '../../client/client.ts';
import { useT } from '../../i18n/index.ts';
import { Badge, Spinner, cn } from '../../ui/index.ts';

/** How long typing must pause before the expression is asked for again. */
const DEBOUNCE_MS = 300;

type State =
  { status: 'idle' } | { status: 'loading'; previous?: ExprItem } | { status: 'done'; item?: ExprItem; error?: string };

/**
 * "Resolves to": what an expression gives, as `runnerty expr` resolves it with the chain's values, and where
 * each value comes from. Asked when opened and again (debounced) while the text changes; an older answer
 * is cancelled. Never blocks typing.
 */
export function ResolvePopover({
  expression,
  chainId,
  trigger,
  id,
  onOpenChange
}: {
  expression: string;
  chainId: string | null;
  trigger: ReactNode;
  /** Id of the preview, so the field can point at it with aria-describedby while it is open. */
  id?: string;
  onOpenChange?: (open: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<State>({ status: 'idle' });
  const t = useT('expr');

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        setState(current => ({ status: 'loading', previous: current.status === 'done' ? current.item : undefined }));
        api
          .expr({ expression, ...(chainId ? { chain: chainId } : {}) }, controller.signal)
          .then(result => setState({ status: 'done', item: result.items[0], error: result.error }))
          .catch(error => {
            if ((error as Error).name === 'AbortError') return;
            setState({ status: 'done', error: errorMessage(error) });
          });
      },
      state.status === 'idle' ? 0 : DEBOUNCE_MS
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
    // `state` is read only to skip the first delay.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, expression, chainId]);

  return (
    <Popover.Root
      open={open}
      onOpenChange={next => {
        setOpen(next);
        onOpenChange?.(next);
        if (!next) setState({ status: 'idle' });
      }}
    >
      <Popover.Trigger
        aria-label={t('resolve.title')}
        title={t('resolve.title')}
        className="flex size-[24px] items-center justify-center rounded-[5px] text-fg-3 hover:bg-tile-hover hover:text-fg data-[state=open]:bg-tile-hover data-[state=open]:text-fg [&_svg]:size-3.5"
      >
        {trigger}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="left"
          align="start"
          sideOffset={10}
          collisionPadding={12}
          aria-label={t('resolve.title')}
          className="rs-pop z-50 w-[320px] rounded-card border border-line-strong bg-raised p-3 shadow-float"
          onOpenAutoFocus={event => event.preventDefault()}
        >
          <ResolveBody id={id} expression={expression} state={state} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ResolveBody({ id, expression, state }: { id?: string; expression: string; state: State }) {
  const item = state.status === 'done' ? state.item : state.status === 'loading' ? state.previous : undefined;
  const error = state.status === 'done' ? (state.item?.error ?? state.error) : undefined;
  const t = useT('expr');
  return (
    <div id={id} className="flex flex-col gap-2.5" aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-fg">{t('resolve.title')}</h3>
        {state.status === 'loading' && <Spinner />}
      </div>
      <code className="block max-h-20 overflow-auto rounded-small bg-tile px-2 py-1.5 font-mono text-[11.5px] break-all whitespace-pre-wrap text-fg-2">
        {expression || t('resolve.empty')}
      </code>
      {error && <p className="text-xs text-error">{error}</p>}
      {item && !item.error && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center gap-2 text-2xs text-fg-3">
            {t('resolve.value')}
            {item.type && <Badge mono>{item.type}</Badge>}
          </div>
          {item.hidden ? (
            <p className="text-xs text-fg-3">{t('resolve.hidden')}</p>
          ) : (
            <code className="block max-h-32 overflow-auto rounded-small border border-line px-2 py-1.5 font-mono text-[11.5px] break-all whitespace-pre-wrap text-fg">
              {formatValue(item.value)}
            </code>
          )}
        </div>
      )}
      {item && item.uses.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="text-2xs text-fg-3">{t('resolve.uses')}</div>
          <ul className="flex flex-col">
            {item.uses.map(use => (
              <UseRow key={`${use.kind}:${use.name}`} use={use} />
            ))}
          </ul>
        </div>
      )}
      {!item && !error && state.status !== 'loading' && <p className="text-xs text-fg-3">{t('resolve.nothing')}</p>}
    </div>
  );
}

const ORIGIN = {
  given: 'origin.given',
  engine: 'origin.engine',
  chain: 'origin.chain',
  config: 'origin.config',
  environment: 'origin.environment',
  execution: 'origin.execution',
  unknown: 'origin.unknown'
} as const satisfies Record<ExprUse['origin'], string>;

function UseRow({ use }: { use: ExprUse }) {
  const missing = use.origin === 'unknown' || (!use.present && use.origin !== 'execution');
  const later = use.origin === 'execution';
  const t = useT('expr');
  return (
    <li className="flex min-h-6 items-center gap-2 border-b border-line py-1 text-xs last:border-b-0">
      <span className={cn('min-w-0 flex-1 truncate font-mono text-[11.5px]', missing ? 'text-error' : 'text-fg')}>
        {use.kind === 'env' ? `@ENV(${use.name})` : use.name}
      </span>
      <span className={cn('shrink-0 text-2xs', missing ? 'text-error' : later ? 'text-fg-3' : 'text-fg-2')}>
        {missing ? t('origin.unknown') : t(ORIGIN[use.origin])}
      </span>
      {use.hidden ? (
        <span className="shrink-0 text-2xs text-fg-3">{t('resolve.hiddenValue')}</span>
      ) : (
        use.present &&
        use.value !== undefined && (
          <span className="max-w-24 shrink-0 truncate font-mono text-2xs text-fg-3" title={formatValue(use.value)}>
            {formatValue(use.value)}
          </span>
        )
      )}
    </li>
  );
}

function formatValue(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value === '' ? '""' : value;
  return JSON.stringify(value, null, 2);
}
