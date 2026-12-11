import { useLayoutEffect, useRef, useState } from 'react';

/**
 * Whether a wrapping toolbar should drop the labels of its secondary buttons: true when, with every label shown, its
 * items do not fit on one line. It measures the toolbar itself, so it follows the language (Spanish labels are
 * longer) and the width of the page, not a fixed breakpoint. `key` (the language, for example) starts again with the
 * labels shown when it changes.
 *
 * The toolbar is a flex row that wraps; an item marked `data-toolbar-spacer` (a `flex-1` gap) is not measured.
 */
export function useCompactToolbar(element: HTMLElement | null, key: unknown): boolean {
  const [compact, setCompact] = useState(false);
  /** The width the items need on one line with their labels (measured while they are shown). */
  const needed = useRef(0);

  useLayoutEffect(() => {
    needed.current = 0;
    setCompact(false);
  }, [key]);

  useLayoutEffect(() => {
    if (!element) return;
    const measure = (): void => {
      const width = element.clientWidth;
      if (!compact) {
        const items = [...element.children].filter(
          (child): child is HTMLElement => child instanceof HTMLElement && !child.hasAttribute('data-toolbar-spacer')
        );
        if (items.length === 0) return;
        const gap = Number.parseFloat(getComputedStyle(element).columnGap) || 0;
        needed.current = items.reduce((sum, item) => sum + item.getBoundingClientRect().width, 0) + gap * items.length;
        if (needed.current > width) setCompact(true);
      } else if (needed.current > 0 && needed.current <= width) setCompact(false);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [element, compact, key]);

  return compact;
}
