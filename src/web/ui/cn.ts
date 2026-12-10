import { clsx } from 'clsx';
import type { ClassValue } from 'clsx';

/** Joins class names (clsx). Components put the caller's `className` last so it can override. */
export function cn(...values: ClassValue[]): string {
  return clsx(values);
}
