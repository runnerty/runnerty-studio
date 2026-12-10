import { useEffect } from 'react';
import type { RefObject } from 'react';
import { pathToString, type JsonPath } from '../../../shared/jsonedit.ts';

/**
 * Brings a field into view and flashes it: the element with `data-field-path` equal to the path, or to its
 * longest prefix that is shown. Runs after `tick` changes (and the tab has rendered).
 */
export function useFocusField(
  root: RefObject<HTMLElement | null>,
  path: JsonPath | null,
  tick: number,
  ready: unknown
): void {
  useEffect(() => {
    if (!path || path.length === 0 || !root.current) return;
    const timer = setTimeout(() => {
      const container = root.current;
      if (!container) return;
      let target: HTMLElement | null = null;
      for (let length = path.length; length > 0 && !target; length--) {
        const key = pathToString(path.slice(0, length));
        target = container.querySelector<HTMLElement>(`[data-field-path="${CSS.escape(key)}"]`);
      }
      if (!target) return;
      target.scrollIntoView({ block: 'center', behavior: 'smooth' });
      target.animate(
        [
          { boxShadow: '0 0 0 2px rgba(76, 130, 255, 0.85)', backgroundColor: 'rgba(47, 107, 255, 0.10)' },
          { boxShadow: '0 0 0 2px rgba(76, 130, 255, 0)', backgroundColor: 'rgba(47, 107, 255, 0)' }
        ],
        { duration: 1600, easing: 'ease-out' }
      );
      const control = target.querySelector<HTMLElement>('.cm-content, input, textarea, button[role="combobox"]');
      control?.focus({ preventScroll: true });
    }, 60);
    return () => clearTimeout(timer);
    // `path` is new on every select; `tick` says when to run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ready]);
}

/** The tab of the process inspector that shows a path. */
export function processTabFor(path: JsonPath | null): string | null {
  if (!path || path.length === 0) return null;
  const first = String(path[0]);
  if (first === 'exec') return 'exec';
  if (
    [
      'depends_process',
      'when',
      'expect',
      'retries',
      'retry_delay',
      'timeout',
      'queue',
      'priority',
      'chain_action_on_fail',
      'ignore_in_final_chain_status',
      'fail_on_child_fail',
      'notificate_only_last_fail'
    ].includes(first)
  )
    return 'flow';
  if (
    ['outputs', 'files', 'output_share', 'output', 'output_iterable', 'output_order', 'output_filter'].includes(first)
  )
    return 'data';
  if (first === 'notifications') return 'notify';
  if (['id', 'name', 'for_each'].includes(first)) return 'general';
  return 'json';
}

/** The tab of the chain inspector that shows a path. */
export function chainTabFor(path: JsonPath | null): string | null {
  if (!path || path.length === 0) return null;
  const first = String(path[0]);
  if (['triggers', 'depends_chains', 'deadlines'].includes(first)) return 'starts';
  if (first === 'defaults_processes') return 'defaults';
  if (first === 'notifications') return 'notify';
  if (['meta', 'runnerty.io', 'iterable', 'input', 'max_parallel', 'abort_iteration_serie_on_error'].includes(first))
    return 'more';
  if (['processes', 'sequence'].includes(first)) return 'json';
  return 'general';
}
