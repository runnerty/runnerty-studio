/**
 * The module selects of the inspector (the executor of a process, the notifier of a notification, the trigger of a
 * chain): the declarations of config.json, then (each group under its label) the installed modules of that kind
 * not declared, the official ones not installed, and a last entry for a package outside the official list. Picking
 * one of the other groups declares it (installing it first, after asking) and uses it where the select is.
 */
import { useMemo } from 'react';
import type { ReactNode } from 'react';
import { Cog, Download, PackageCheck, PackageSearch } from 'lucide-react';
import type { ConfigKind, ModuleRef } from '../../../shared/model/index.ts';
import { useProject } from '../../client/queries.ts';
import { useT } from '../../i18n/index.ts';
import type { SelectOption, SelectOptionGroup } from '../../ui/index.ts';
import { shortModuleName } from '../config/model.tsx';
import { ModuleIcon } from '../modules/ModuleIcon.tsx';
import { moduleChoices, type ModuleTarget } from '../modules/module-use.ts';
import {
  declareInstalledModule,
  requestModuleInstall,
  requestPackageInstall,
  usePickerCatalog,
  wantModuleCatalog
} from '../modules/ModuleInstallDialog.tsx';

/** Values of the options that are not a declaration (`@` is not allowed in a declared id). */
const INSTALLED = '@installed:';
const OFFICIAL = '@official:';
const OTHER = '@other';

function GroupLabel({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <>
      <span className="flex [&_svg]:size-3" aria-hidden="true">
        {icon}
      </span>
      {children}
    </>
  );
}

/**
 * The label of a declared module in a select: its icon (the logo of its technology, or the icon of what it does)
 * and its id. The icon is part of the label, so the closed select shows it too.
 */
export function moduleLabel(kind: ConfigKind, ref: { id: string; type?: string | null }, text?: ReactNode): ReactNode {
  return (
    <span className="inline-flex min-w-0 items-center gap-2 align-middle">
      <ModuleIcon plain kind={kind} type={ref.type} id={ref.id} size={14} aria-hidden="true" />
      <span className="min-w-0 truncate">{text ?? ref.id}</span>
    </span>
  );
}

export interface ModulePicker {
  /** The options of the select: `declared` as they are when the other groups cannot be used, else under groups. */
  options(declared: SelectOption[]): (SelectOption | SelectOptionGroup)[];
  /**
   * Handles a value of the other groups (declares, or asks to install) and returns true; false for a declared id.
   * `triggerId`: the select, where the focus goes back after the dialog.
   */
  choose(value: string, triggerId: string): boolean;
  /** For `onOpenChange` of the select: the official list is read once a picker opens. */
  opened(open: boolean): void;
}

/**
 * The picker of a module kind for a target. `target` null: the other groups are not offered (the element cannot be
 * changed, or it has no id to be found again once the module is installed).
 */
export function useModulePicker(
  kind: ConfigKind,
  declared: readonly ModuleRef[],
  target: ModuleTarget | null
): ModulePicker {
  const t = useT('inspector');
  const modules = useProject().data?.modules;
  const catalog = usePickerCatalog().data;
  const choices = useMemo(
    () => moduleChoices(kind, declared, modules ?? [], catalog),
    [kind, declared, modules, catalog]
  );
  return {
    options(declaredOptions) {
      if (!target) return declaredOptions;
      const installed: SelectOption[] = choices.installed.map(module => ({
        value: `${INSTALLED}${module.name}`,
        icon: <ModuleIcon plain kind={kind} type={module.type} size={14} />,
        label: <span className="font-mono">{shortModuleName(module.name)}</span>,
        description: `${module.name} ${module.version}`,
        hint: t('exec.declareHint')
      }));
      const official: SelectOption[] = choices.official.map(module => ({
        value: `${OFFICIAL}${module.name}`,
        icon: <ModuleIcon plain kind={kind} type={module.name} size={14} />,
        label: module.title,
        description: module.description,
        hint: t('exec.installHint')
      }));
      // Grouped whenever the other groups can show: the official list may arrive while the list is open, and the
      // option that has the focus must not be mounted again.
      return [
        { label: <GroupLabel icon={<Cog />}>{t('exec.group.declared')}</GroupLabel>, options: declaredOptions },
        { label: <GroupLabel icon={<PackageCheck />}>{t('exec.group.installed')}</GroupLabel>, options: installed },
        { label: <GroupLabel icon={<Download />}>{t('exec.group.official')}</GroupLabel>, options: official },
        {
          label: <GroupLabel icon={<PackageSearch />}>{t('picker.group.other')}</GroupLabel>,
          options: [
            {
              value: OTHER,
              label: t('picker.other'),
              // With a second line, the option's name is its whole visible text.
              description: t('picker.otherDescription'),
              hint: t('picker.otherHint')
            }
          ]
        }
      ];
    },
    choose(value, triggerId) {
      if (!target) return false;
      const opener = () => document.getElementById(triggerId);
      if (value.startsWith(INSTALLED)) {
        const module = choices.installed.find(item => item.name === value.slice(INSTALLED.length));
        if (module) declareInstalledModule(module, target, modules ?? []);
        return true;
      }
      if (value.startsWith(OFFICIAL)) {
        const module = choices.official.find(item => item.name === value.slice(OFFICIAL.length));
        if (module) requestModuleInstall(module, target, opener);
        return true;
      }
      if (value === OTHER) {
        requestPackageInstall(target, opener);
        return true;
      }
      return false;
    },
    opened(open) {
      if (open && target) wantModuleCatalog();
    }
  };
}
