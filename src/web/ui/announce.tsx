/**
 * The one live region of the app (polite): what a screen reader user hears about things that happen away from
 * the focus — a page that opened, validation finished, a run that started or ended, an edit made on the canvas.
 * Toasts announce themselves (Radix Toast has its own region); do not announce what a toast already says.
 *
 *   announce('3 problems');           // polite
 *   <Announcer />                      // mount once, at the root
 */
import { useEffect, useState } from 'react';

type Listener = (message: string) => void;
const listeners = new Set<Listener>();
let last = { message: '', at: 0 };

/** Says `message` politely. The same message twice within a second is said once. */
export function announce(message: string): void {
  const text = message.trim();
  if (!text) return;
  const now = Date.now();
  if (text === last.message && now - last.at < 1000) return;
  last = { message: text, at: now };
  listeners.forEach(fn => fn(text));
}

export function Announcer() {
  // [text, n]: a new n re-renders the same text, so it is read again.
  const [message, setMessage] = useState<[string, number]>(['', 0]);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const listener: Listener = text => {
      // Cleared first and set on the next tick: screen readers read a change of the region's text.
      setMessage(([, n]) => ['', n + 1]);
      clearTimeout(timer);
      timer = setTimeout(() => setMessage(([, n]) => [text, n]), 60);
    };
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      clearTimeout(timer);
    };
  }, []);
  return (
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true" data-announcer="">
      {message[0] ? <span key={message[1]}>{message[0]}</span> : null}
    </div>
  );
}
