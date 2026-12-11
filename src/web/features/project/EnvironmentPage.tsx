import { useMemo } from 'react';
import { FileText, KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import type { FileKind } from '../../../shared/api.ts';
import { isObject, lineColumn, nodeAt, pathStartsWith, pathToString, type JsonPath } from '../../../shared/jsonedit.ts';
import { indexChain, type ProjectModel } from '../../../shared/model/index.ts';
import { Badge, Card, CardHeader, EmptyState, Skeleton, TBody, THead, Table, Td, Th, Tr, cn } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { paths } from '../../app/router.ts';
import { useProject } from '../../client/queries.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';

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
      return `server ${server.id}${rest.length > 1 ? ` › ${pathToString(rest.slice(1))}` : ''}`;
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
  return useMemo(() => {
    const map = new Map<string, EnvUse[]>();
    for (const use of scanEnvUses(project)) map.set(use.name, [...(map.get(use.name) ?? []), use]);
    return map;
  }, [project]);
}

function SetBadge({ set }: { set: boolean }) {
  return set ? <Badge tone="success">set</Badge> : <Badge tone="warning">empty</Badge>;
}

/** Names of the env file with set / empty (Overview). */
export function EnvList({ compact }: { compact?: boolean }) {
  const project = useProject();
  if (project.isLoading) return <Skeleton className="h-32" />;
  const names = project.data?.env.names ?? [];
  if (!names.length)
    return (
      <p className="text-xs text-fg-3">
        {project.data?.env.file ? 'The env file has no variables.' : 'The project has no env file.'}
      </p>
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

export function EnvironmentPage() {
  const project = useProject();
  const uses = useEnvUses();
  const env = project.data?.env;
  const names = env?.names ?? [];
  const missing = [...uses.keys()].filter(name => !names.some(n => n.name === name)).sort();
  const file = env?.file ?? '.env';
  return (
    <Page>
      <PageHeader
        title="Environment"
        description={`Variables of ${file} and where the project reads them with @ENV. Values never reach this page.`}
      />
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="flex items-start gap-2.5 rounded-card border border-line bg-card px-4 py-3 text-xs leading-[18px] text-fg-2">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-end" aria-hidden="true" />
          <p>
            Only names reach this page: whether each one has a value is checked on the server, and values never leave
            it. Secrets belong in {file}, read with <code className="font-mono text-fg">@ENV(NAME)</code>, never written
            in config.json or a chain.
          </p>
        </div>
        <div className="flex items-start gap-2.5 rounded-card border border-line bg-card px-4 py-3 text-xs leading-[18px] text-fg-2">
          <FileText className="mt-0.5 size-4 shrink-0 text-fg-3" aria-hidden="true" />
          <p>
            To add one, write a line <code className="font-mono text-fg">NAME=value</code> in {file} with your editor:
            the Studio never writes it, and reads the names again when the file changes. Keep {file} out of version
            control.
          </p>
        </div>
      </div>
      {missing.length > 0 && (
        <Card className="border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)]">
          <CardHeader
            icon={<TriangleAlert className="text-warning" />}
            title={
              missing.length === 1
                ? 'Read but not in the env file'
                : `${missing.length} names read but not in the env file`
            }
            description={`The project reads them with @ENV, but ${file} does not define them: an unset @ENV is an empty text. A likely mistake, unless the shell that starts runnerty sets them.`}
          />
          <Table>
            <THead>
              <tr>
                <Th className="w-64">Name</Th>
                <Th>Read in</Th>
              </tr>
            </THead>
            <TBody>
              {missing.map(name => (
                <Tr key={name}>
                  <Td mono className="pt-2.5 align-top text-warning">
                    {name}
                  </Td>
                  <Td className="py-2">
                    <UseList uses={uses.get(name) ?? []} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        </Card>
      )}
      <Card>
        <CardHeader
          title="Variables"
          description={env?.file ?? 'No env file'}
          actions={<Badge>{names.length}</Badge>}
        />
        {project.isLoading ? (
          <div className="px-4 pb-4">
            <Skeleton className="h-40" />
          </div>
        ) : project.isError ? (
          <EmptyState
            compact
            tone="error"
            icon={<TriangleAlert />}
            title="Could not load the environment"
            description={project.error.message}
          />
        ) : names.length === 0 ? (
          <EmptyState
            compact
            icon={<KeyRound />}
            title={env?.file ? 'No variables' : 'No env file'}
            description={
              env?.file
                ? `${env.file} has no variables.`
                : 'Create a .env where runnerty starts, with one NAME=value per line.'
            }
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <Th className="w-64">Name</Th>
                <Th className="w-36">Value</Th>
                <Th>Read in</Th>
              </tr>
            </THead>
            <TBody>
              {names.map(n => {
                const list = uses.get(n.name) ?? [];
                return (
                  <Tr key={n.name}>
                    <Td mono className="pt-2.5 align-top text-fg">
                      {n.name}
                    </Td>
                    <Td className="pt-2 align-top">
                      <SetBadge set={n.set} />
                      {!n.set && list.length > 0 && (
                        <p className="mt-1 text-2xs whitespace-nowrap text-warning">read as an empty text</p>
                      )}
                    </Td>
                    <Td className="py-2">
                      {list.length ? (
                        <UseList uses={list} />
                      ) : (
                        <span className="text-fg-3">Not read by the project files.</span>
                      )}
                    </Td>
                  </Tr>
                );
              })}
            </TBody>
          </Table>
        )}
      </Card>
    </Page>
  );
}
