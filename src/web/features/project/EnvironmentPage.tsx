import type { ReactNode } from 'react';
import { useMemo, useState } from 'react';
import { FilePlus2, FileText, KeyRound, Plus, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { EnvStatus, FileKind } from '../../../shared/api.ts';
import { isObject, lineColumn, nodeAt, pathStartsWith, pathToString, type JsonPath } from '../../../shared/jsonedit.ts';
import { indexChain, type ProjectModel } from '../../../shared/model/index.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Skeleton,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
  cn
} from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { paths } from '../../app/router.ts';
import { useProject } from '../../client/queries.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';
import { getT, useLanguage, useT } from '../../i18n/index.ts';
import { EnvStateBadge, EnvValueCell, EnvValueField, envStateOf, useEnvStatus, type EnvState } from './env.tsx';
import { EnvChangeDialog, type EnvChangeKind } from './EnvChangeDialog.tsx';

/** One place of the project that reads an environment variable. */
export interface EnvUse {
  name: string;
  fileId: string;
  kind: FileKind;
  line: number;
  /** Where, in words: `executor mysql_shop › password`, `ORDERS_PIPELINE › GET_PENDING · exec.command`. */
  label: string;
  /** An in-app link to the place, when there is one. */
  href?: string;
}

const ENV_CALL = /@G?ENV\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/gi;
const DECLARATION_SECTIONS: Record<string, string> = {
  executors: 'executor',
  notifiers: 'notifier',
  triggers: 'trigger'
};

/** A path of the config in words: declarations and servers by their id. */
function configLabel(config: unknown, path: JsonPath): string {
  const [head, index, ...rest] = path;
  if (typeof head === 'string' && head in DECLARATION_SECTIONS && typeof index === 'number' && isObject(config)) {
    const list = config[head];
    const item = Array.isArray(list) ? list[index] : undefined;
    if (isObject(item) && typeof item.id === 'string')
      return `${DECLARATION_SECTIONS[head]} ${item.id}${rest.length ? ` › ${pathToString(rest)}` : ''}`;
  }
  if (head === 'general' && index === 'servers' && typeof rest[0] === 'number' && isObject(config)) {
    const servers = isObject(config.general) ? config.general.servers : undefined;
    const server = Array.isArray(servers) ? servers[rest[0]] : undefined;
    if (isObject(server) && typeof server.id === 'string')
      return `${getT('project')('env.use.server', { id: server.id })}${rest.length > 1 ? ` › ${pathToString(rest.slice(1))}` : ''}`;
  }
  return pathToString(path);
}

/** Every `@ENV(NAME)` / `@GENV(NAME)` written in the project (as the editor has it), with where it is. */
export function scanEnvUses(project: ProjectModel): EnvUse[] {
  const uses: EnvUse[] = [];
  const configBase = project.config.path;
  for (const document of project.documents.values()) {
    const chains = project.chains.filter(chain => chain.fileId === document.id && chain.value);
    const describe = (name: string, path: JsonPath, inKey: boolean): EnvUse => {
      const node = nodeAt(document.parsed.tree, path);
      const element = inKey ? (node?.parent ?? node) : node?.parent?.type === 'property' ? node.parent : node;
      const line = element ? lineColumn(document.text, element.offset).line : 0;
      const base = { name, fileId: document.id, kind: document.kind, line };
      if (document.kind === 'config' && pathStartsWith(path, configBase)) {
        const relative = path.slice(configBase.length);
        const config = configBase.reduce<unknown>(
          (value, key) => (isObject(value) ? value[String(key)] : undefined),
          document.parsed.value
        );
        return { ...base, label: configLabel(config, relative), href: paths.config(pathToString(relative)) };
      }
      const chain = chains.find(item => pathStartsWith(path, item.path));
      if (chain?.id) {
        const relative = path.slice(chain.path.length);
        let process: { key: string; path: JsonPath } | undefined;
        for (const entry of indexChain(chain.value).byKey.values())
          if (pathStartsWith(relative, entry.path) && (!process || entry.path.length > process.path.length))
            process = { key: entry.key, path: entry.path };
        const inner = process ? relative.slice(process.path.length) : relative;
        return {
          ...base,
          label: `${chain.id}${process ? ` › ${process.key}` : ''}${inner.length ? ` · ${pathToString(inner)}` : ''}`,
          href: paths.chain(chain.id, { process: process?.key, path: inner.length ? pathToString(inner) : undefined })
        };
      }
      return { ...base, label: pathToString(path) || document.id };
    };
    const walk = (value: unknown, path: JsonPath, inKey = false): void => {
      if (typeof value === 'string') {
        for (const match of value.matchAll(ENV_CALL)) uses.push(describe(match[1], path, inKey));
      } else if (Array.isArray(value)) value.forEach((item, index) => walk(item, [...path, index]));
      else if (isObject(value))
        for (const [key, inner] of Object.entries(value)) {
          walk(key, [...path, key], true);
          walk(inner, [...path, key]);
        }
    };
    walk(document.parsed.value, []);
  }
  return uses;
}

function useEnvUses(): Map<string, EnvUse[]> {
  const project = useProjectModel();
  const language = useLanguage(); // the labels have words (`server main`)
  return useMemo(() => {
    void language;
    const map = new Map<string, EnvUse[]>();
    for (const use of scanEnvUses(project)) map.set(use.name, [...(map.get(use.name) ?? []), use]);
    return map;
  }, [project, language]);
}

function SetBadge({ set }: { set: boolean }) {
  const t = useT('project');
  return set ? <Badge tone="success">{t('env.set')}</Badge> : <Badge tone="warning">{t('env.empty')}</Badge>;
}

/** Names of the env file with set / empty (Overview). */
export function EnvList({ compact }: { compact?: boolean }) {
  const t = useT('project');
  const project = useProject();
  if (project.isLoading) return <Skeleton className="h-32" />;
  const names = project.data?.env.names ?? [];
  if (!names.length)
    return (
      <p className="text-xs text-fg-3">{project.data?.env.file ? t('env.list.fileEmpty') : t('env.list.noFile')}</p>
    );
  return (
    <ul className={cn('grid gap-1.5', compact ? 'grid-cols-1' : 'grid-cols-2')}>
      {names.map(n => (
        <li key={n.name} className="flex min-w-0 items-center gap-2 rounded-control bg-tile px-2.5 py-1.5">
          <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{n.name}</span>
          <SetBadge set={n.set} />
        </li>
      ))}
    </ul>
  );
}

/** The places that read a variable: links to the config field or the process. */
function UseList({ uses }: { uses: EnvUse[] }) {
  return (
    <ul className="flex flex-col gap-0.5">
      {uses.map((use, index) => (
        <li key={index} className="flex min-w-0 items-baseline gap-2 text-[11.5px]">
          {use.href ? (
            <a href={use.href} className="min-w-0 truncate font-mono text-fg-2 hover:text-fg hover:underline">
              {use.label}
            </a>
          ) : (
            <span className="min-w-0 truncate font-mono text-fg-2">{use.label}</span>
          )}
          <span className="shrink-0 font-mono text-2xs text-fg-3">
            {use.fileId}:{use.line}
          </span>
        </li>
      ))}
    </ul>
  );
}

interface EnvRow {
  name: string;
  state: EnvState;
  uses: EnvUse[];
  inExample: boolean;
}

/** Every name of the project: read with @ENV (as edited), in the env file, in .env.example. By name. */
function envRows(status: EnvStatus | undefined, uses: Map<string, EnvUse[]>): EnvRow[] {
  const names = new Set([...uses.keys(), ...(status?.names ?? []).map(n => n.name), ...(status?.example.names ?? [])]);
  return [...names]
    .sort((a, b) => a.localeCompare(b))
    .map(name => ({
      name,
      state: envStateOf(status, name),
      uses: uses.get(name) ?? [],
      inExample: Boolean(status?.example.names.includes(name))
    }));
}

/** A notice above the table: a full border and a soft tint, an icon, a text and an action. */
function Notice({
  tone,
  icon,
  children,
  action
}: {
  tone: 'info' | 'warning';
  icon: ReactNode;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border px-4 py-3 text-xs leading-[18px]',
        tone === 'warning'
          ? 'border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft text-fg'
          : 'border-line bg-card text-fg-2'
      )}
    >
      <span className={cn('flex shrink-0 [&_svg]:size-4', tone === 'warning' ? 'text-warning' : 'text-fg-3')}>
        {icon}
      </span>
      <p className="min-w-0 flex-1">{children}</p>
      {action}
    </div>
  );
}

export function EnvironmentPage() {
  const t = useT('project');
  const app = useT('app');
  const query = useEnvStatus();
  const uses = useEnvUses();
  const [dialog, setDialog] = useState<EnvChangeKind | null>(null);
  const status = query.data;
  const file = status?.file ?? '.env';
  const rows = envRows(status, uses);
  const unset = rows.filter(row => row.state !== 'set' && row.uses.length > 0).length;
  const writable = Boolean(status?.writable);
  const code = (text: ReactNode) => <code className="font-mono text-fg">{text}</code>;
  const missingFromExample = status
    ? [...uses.keys(), ...status.names.map(n => n.name)].some(name => !status.example.names.includes(name))
    : false;
  const exampleMissingInEnv = status
    ? status.example.names.some(name => envStateOf(status, name) === 'missing')
    : false;

  const actions = status && writable && (
    <>
      {status.example.exists && (
        <Button
          size="sm"
          icon={<FilePlus2 />}
          disabled={status.exists && !exampleMissingInEnv}
          onClick={() => setDialog('from-example')}
        >
          {status.exists ? t('env.action.copyFromExample') : t('env.action.createFromExample')}
        </Button>
      )}
      <Button size="sm" icon={<FileText />} disabled={!missingFromExample} onClick={() => setDialog('example')}>
        {t('env.action.updateExample')}
      </Button>
    </>
  );

  return (
    <Page>
      {/* How the page keeps secrets, for whoever asks; what to do about a problem stays on the page. */}
      <PageHeader
        title={app('page.environment')}
        description={
          <span className="flex flex-col gap-1.5">
            <span>{t('env.description', { file })}</span>
            <span>{t.rich('env.namesOnly', { file, code })}</span>
            {writable && <span>{t.rich('env.writtenAtOnce', { file, code })}</span>}
            {status?.fromFlag && writable && <span>{t.rich('env.fromFlag', { file, code })}</span>}
          </span>
        }
      />
      {status && !writable && (
        <Notice tone="warning" icon={<TriangleAlert />}>
          {t('env.readOnly', { file })} {t.rich('env.howToAdd', { file, code })}
        </Notice>
      )}
      {status?.gitignore && !status.gitignore.covers && (
        <Notice
          tone="warning"
          icon={<TriangleAlert />}
          action={
            <Button size="sm" icon={<ShieldCheck />} onClick={() => setDialog('gitignore')}>
              {t('env.gitignore.action', { line: status.gitignore.line })}
            </Button>
          }
        >
          {status.gitignore.exists ? t('env.gitignore.notCovered', { file }) : t('env.gitignore.noFile', { file })}
        </Notice>
      )}
      <Card>
        <CardHeader
          title={
            <span className="flex min-w-0 items-center gap-2">
              {t('env.variables')}
              {status?.exists && <span className="font-mono text-[11.5px] font-normal text-fg-3">{status.file}</span>}
            </span>
          }
          actions={actions}
        />
        {status && !status.exists && (
          <p className="-mt-1.5 px-4 pb-2.5 text-xs text-fg-3">{t('env.notCreated', { file: status.file })}</p>
        )}
        {query.isLoading ? (
          <div className="px-4 pb-4">
            <Skeleton className="h-40" />
          </div>
        ) : query.isError ? (
          <EmptyState
            compact
            tone="error"
            icon={<TriangleAlert />}
            title={t('env.loadError')}
            description={query.error.message}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            icon={<KeyRound />}
            title={status?.exists ? t('env.noVariables') : t('env.noFile')}
            description={status?.exists ? t('env.fileEmpty', { file }) : t('env.createFile', { file })}
          />
        ) : (
          <>
            {unset > 0 && (
              <p className="flex items-center gap-2 px-4 pb-2.5 text-xs text-warning">
                <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
                {writable ? t('env.unset', { count: unset }) : t('env.unset.readOnly', { count: unset, file })}
              </p>
            )}
            <Table>
              <THead>
                <tr>
                  <Th className="w-72">{t('env.column.name')}</Th>
                  <Th>{t('env.column.readIn')}</Th>
                  {writable && <Th className="w-80">{t('env.column.value')}</Th>}
                </tr>
              </THead>
              <TBody>
                {rows.map(row => (
                  <Tr key={row.name}>
                    {/* Only a name without a value says its state: a value set is the normal case. */}
                    <Td className="pt-2.5 align-top">
                      <span className="flex flex-wrap items-center gap-2">
                        <span
                          className={cn(
                            'font-mono text-[11.5px]',
                            row.state !== 'set' && row.uses.length ? 'text-warning' : 'text-fg'
                          )}
                        >
                          {row.name}
                        </span>
                        {row.state !== 'set' && <EnvStateBadge state={row.state} />}
                      </span>
                      {row.state !== 'set' && row.uses.length > 0 && (
                        <span className="mt-1 block text-2xs text-warning">{t('env.readAsEmpty')}</span>
                      )}
                      {status?.example.exists && !row.inExample && (
                        <span className="mt-0.5 block text-2xs text-fg-3">{t('env.notInExample')}</span>
                      )}
                    </Td>
                    <Td className="py-2 align-top">
                      {row.uses.length ? (
                        <UseList uses={row.uses} />
                      ) : (
                        <span className="text-fg-3">{t('env.notRead')}</span>
                      )}
                    </Td>
                    {writable && (
                      <Td className="py-1.5 align-top">
                        <EnvValueCell name={row.name} state={row.state} file={file} explain />
                      </Td>
                    )}
                  </Tr>
                ))}
              </TBody>
            </Table>
          </>
        )}
        {writable && <NewVariable file={file} taken={rows.map(row => row.name)} />}
      </Card>
      {dialog && (
        <EnvChangeDialog
          kind={dialog}
          open
          onOpenChange={open => !open && setDialog(null)}
          names={dialog === 'example' ? [...uses.keys()] : undefined}
        />
      )}
    </Page>
  );
}

/** A name the project does not read yet (for a module of its own, a script): name, value, Save. */
function NewVariable({ file, taken }: { file: string; taken: string[] }) {
  const t = useT('project');
  const [name, setName] = useState('');
  const [adding, setAdding] = useState(false);
  const valid = /^[A-Za-z_][A-Za-z0-9_]*$/.test(name);
  const problem = !name ? null : !valid ? t('env.new.invalid') : taken.includes(name) ? t('env.new.taken') : null;
  if (!adding)
    return (
      <div className="border-t border-line px-4 py-2.5">
        <Button size="sm" variant="subtle" icon={<Plus />} onClick={() => setAdding(true)}>
          {t('env.new')}
        </Button>
      </div>
    );
  return (
    <div className="grid grid-cols-1 items-start gap-2 border-t border-line px-4 py-3 md:grid-cols-[14rem_minmax(0,1fr)]">
      <div className="flex flex-col gap-1">
        <Input
          size="sm"
          mono
          autoFocus
          aria-label={t('env.new.name')}
          aria-invalid={Boolean(problem)}
          placeholder="API_KEY"
          value={name}
          onChange={event => setName(event.target.value.trim())}
          onKeyDown={event => {
            if (event.key === 'Escape') {
              setName('');
              setAdding(false);
            }
          }}
        />
        {problem && <span className="text-2xs text-warning">{problem}</span>}
      </div>
      {valid && !problem ? (
        <EnvValueField
          name={name}
          file={file}
          note
          onSaved={() => {
            setName('');
            setAdding(false);
          }}
          onCancel={() => {
            setName('');
            setAdding(false);
          }}
        />
      ) : (
        <p className="pt-1.5 text-2xs text-fg-3">{t('env.new.hint')}</p>
      )}
    </div>
  );
}
