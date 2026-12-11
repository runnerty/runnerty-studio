/**
 * The motion of the canvas that the blocks and links start themselves: a block or a link that appears after the
 * chain was first drawn comes in (a block fades in, a link draws its light from its source to its target), and a
 * block whose run state goes from running to an end settles with a short ring. Everything else (the cascade of
 * the selected block, the flow into a running block) is CSS on attributes that the canvas sets.
 *
 * Every animation is CSS (`styles/canvas.css`), so `prefers-reduced-motion: reduce` turns all of it off there:
 * nothing here starts a timer or a frame loop.
 */
import { createContext, useContext, useState } from 'react';
import type { AnimationEvent } from 'react';
import type { ProcessRunStatus } from '../../../shared/api.ts';

/** Whether the chain on the canvas was already drawn once: what mounts after that is new. */
export const MotionContext = createContext<{ ready: boolean }>({ ready: false });

/** True when this block or link appeared after the first drawing of the chain (it was added, or came back). */
export function useEntering(): boolean {
  const { ready } = useContext(MotionContext);
  const [entering] = useState(ready);
  return entering;
}

const BUSY = new Set<string>(['running', 'retrying']);
const SETTLED = new Set<string>(['end', 'error', 'stopped']);

/**
 * The state a block has just settled in (from running or retrying to end, error or stopped, as the engine
 * reported it), while its ring plays; null otherwise. A run opened when it was already over settles nothing.
 */
export function useSettle(status: ProcessRunStatus | string | undefined): {
  settle: string | null;
  onAnimationEnd: (event: AnimationEvent) => void;
} {
  const [seen, setSeen] = useState(status);
  const [settle, setSettle] = useState<string | null>(null);
  if (status !== seen) {
    setSeen(status);
    setSettle(seen && BUSY.has(seen) && status && SETTLED.has(status) ? status : null);
  }
  return {
    settle,
    onAnimationEnd: event => {
      if (event.target === event.currentTarget) setSettle(null);
    }
  };
}
