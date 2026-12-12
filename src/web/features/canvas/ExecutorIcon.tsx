import { ModuleIcon } from '../modules/ModuleIcon.tsx';
import type { ModuleIconProps } from '../modules/ModuleIcon.tsx';

export type ExecutorIconProps = Omit<ModuleIconProps, 'kind'>;

/** The icon of an executor: the logo of its technology, else the icon of its kind (`ModuleIcon`). */
export function ExecutorIcon(props: ExecutorIconProps) {
  return <ModuleIcon kind="executor" {...props} />;
}
