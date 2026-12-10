import { useMemo } from 'react';
import { KeyRound, ShieldCheck, TriangleAlert } from 'lucide-react';
import { Badge, Card, CardHeader, EmptyState, Skeleton, TBody, THead, Table, Td, Th, Tr, cn } from '../../ui/index.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { useProject } from '../../client/queries.ts';
import { useDocuments } from '../../store/documents.ts';

/** Where each `@ENV(NAME)` is written, from the current texts of the project files. */
function useEnvUses(): Map<string, string[]> {
  const docs = useDocuments(s => s.docs);
  const drafts = useDocuments(s => s.drafts);
  return useMemo(() => {
    const map = new Map<string, string[]>();
    for (const doc of Object.values(docs)) {
      const text = drafts[doc.id] ?? doc.text;
      for (const match of text.matchAll(/@ENV\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)/g)) {
        const files = map.get(match[1]) ?? [];
        if (!files.includes(doc.id)) files.push(doc.id);
        map.set(match[1], files);
      }
    }
    return map;
  }, [docs, drafts]);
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

export function EnvironmentPage() {
  const project = useProject();
  const uses = useEnvUses();
  const env = project.data?.env;
  const names = env?.names ?? [];
  const unknown = [...uses.keys()].filter(name => !names.some(n => n.name === name));
  return (
    <Page>
      <PageHeader
        title="Environment"
        description={
          env?.file
            ? `Variables of ${env.file} and where the project reads them with @ENV.`
            : 'Variables of the env file and where the project reads them with @ENV.'
        }
      />
      <div className="flex items-center gap-2.5 rounded-card border border-line bg-card px-4 py-3 text-xs text-fg-2">
        <ShieldCheck className="size-4 shrink-0 text-end" aria-hidden="true" />
        Only names reach the Studio page: whether each one has a value is checked on the server, and values never leave
        it.
      </div>
      {unknown.length > 0 && (
        <Card>
          <CardHeader
            icon={<TriangleAlert className="text-warning" />}
            title="Read but not in the env file"
            description="The project uses these names with @ENV, but the env file does not define them. They may come from the shell that starts runnerty."
          />
          <ul className="flex flex-wrap gap-1.5 px-4 pb-4">
            {unknown.map(name => (
              <Badge key={name} tone="warning" mono>
                {name}
              </Badge>
            ))}
          </ul>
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
            title="No variables"
            description="The project has no env file, or it is empty."
          />
        ) : (
          <Table>
            <THead>
              <tr>
                <Th>Name</Th>
                <Th>Value</Th>
                <Th>Read in</Th>
              </tr>
            </THead>
            <TBody>
              {names.map(n => (
                <Tr key={n.name}>
                  <Td mono className="text-fg">
                    {n.name}
                  </Td>
                  <Td>
                    <SetBadge set={n.set} />
                  </Td>
                  <Td>
                    {uses.get(n.name)?.length ? (
                      <span className="flex flex-wrap gap-1">
                        {uses.get(n.name)!.map(f => (
                          <Badge key={f} mono>
                            {f}
                          </Badge>
                        ))}
                      </span>
                    ) : (
                      <span className="text-fg-4">not read by the project files</span>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </Page>
  );
}
