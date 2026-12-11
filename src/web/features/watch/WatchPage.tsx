/**
 * `/watch`: a read-only watch of an instance of the project that is already running, through its HTTP API
 * (`general.api` with users). The Studio server logs in once with the user and password typed here, then reads the
 * instance's chains every few seconds; this page shows what it read, live through the `engine` event.
 *
 * It starts, stops and changes nothing. A state is only one the engine's API reported: a process it does not list
 * has no state, a status it does not explain is unknown, and after the connection is lost nothing is shown as current.
 */
import { Component, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Binoculars, Cable, Eye, Info, Network, PlugZap, RefreshCw, TriangleAlert, Unplug } from 'lucide-react';
import type { EngineWatch, ProcessRunState, WatchedChain } from '../../../shared/api.ts';
import { Page, PageHeader } from '../../app/PageHeader.tsx';
import { navigate, paths } from '../../app/router.ts';
import { errorMessage } from '../../client/client.ts';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  SegmentedControl,
  Skeleton,
  StatusDot,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tooltip,
  Tr,
  cn
} from '../../ui/index.ts';
import { ChainCanvas } from '../canvas/index.ts';
import { useChainEditor } from '../chain-editor/useChainEditor.ts';
import { useChains } from '../../store/project.ts';
import { useNow } from '../run/RunHeader.tsx';
import { clock, durationOf, processStatusLabel } from '../run/model.ts';
import { reasonText } from '../run/ProcessesView.tsx';
import { ago, chainStatusView, mapWatchedProcess, socketProblem, urlProblem, watchOverlay } from './model.ts';
import { useWatchStore } from './store.ts';

/** How often the page asks the server for the watch while it is connected (the time of the last read moves). */
const REFRESH_MS = 2000;
/** A read older than this is said to be late. */
const LATE_S = 15;

// ───────────────────────────── Connect ─────────────────────────────

type AddressKind = 'url' | 'socket';

/** The user name typed last, kept while the page is open so "Connect again" does not ask it again. Not a secret. */
let lastUser = '';

function ConnectForm({ previous }: { previous?: string }) {
  const startsAsSocket = previous?.startsWith('/') === true;
  const [kind, setKind] = useState<AddressKind>(startsAsSocket ? 'socket' : 'url');
  const [url, setUrl] = useState(!startsAsSocket && previous ? previous : 'http://127.0.0.1:3456');
  const [socket, setSocket] = useState(startsAsSocket && previous ? previous : '');
  const [user, setUser] = useState(lastUser);
  const [password, setPassword] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  const addressError = kind === 'url' ? urlProblem(url) : socketProblem(socket);
  const missing = !user.trim() ? 'Write the user.' : !password ? 'Write the password.' : null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setTouched(true);
    if (addressError || missing || busy) return;
    // The password leaves the component's state here: it lives only in this request's body.
    const secret = password;
    setPassword('');
    lastUser = user.trim();
    if (passwordRef.current) passwordRef.current.value = '';
    setBusy(true);
    setFailure(null);
    try {
      const watch = await useWatchStore
        .getState()
        .connect(
          kind === 'url'
            ? { url: url.trim(), user: user.trim(), password: secret }
            : { socketPath: socket.trim(), user: user.trim(), password: secret }
        );
      // A refused login comes back as a watch that is not connected, with its error: the page says it above.
      if (!watch.connected && !watch.error) setFailure('The instance did not accept the connection.');
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={event => void submit(event)} autoComplete="off" noValidate className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-fg-2">Address of its API</span>
        <SegmentedControl
          label="Kind of address"
          value={kind}
          onValueChange={setKind}
          options={[
            { value: 'url', label: 'Local URL' },
            { value: 'socket', label: 'Unix socket' }
          ]}
          className="self-start"
        />
      </div>
      {kind === 'url' ? (
        <Field
          label="URL"
          error={touched ? (addressError ?? undefined) : undefined}
          hint="http(s) on 127.0.0.1, localhost or [::1], with the port of general.api and its base path if it has one. Only this machine: the Studio never reaches other hosts, so nothing it reads or sends leaves this computer."
        >
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              mono
              value={url}
              onChange={event => setUrl(event.target.value)}
              placeholder="http://127.0.0.1:3456"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              aria-required="true"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
      ) : (
        <Field
          label="Socket path"
          error={touched ? (socketProblem(socket) ?? undefined) : undefined}
          hint="The unix_socket of general.api, as an absolute path. A socket is on this machine by nature: the Studio never reaches other hosts."
        >
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              mono
              value={socket}
              onChange={event => setSocket(event.target.value)}
              placeholder="/path/to/runnerty-api.sock"
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              aria-required="true"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
      )}
      <div className="grid grid-cols-2 gap-3">
        <Field label="User" error={touched && !user.trim() ? 'Write the user.' : undefined}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              value={user}
              onChange={event => setUser(event.target.value)}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              aria-required="true"
              autoComplete="off"
              spellCheck={false}
            />
          )}
        </Field>
        <Field label="Password" error={touched && !password && !busy ? 'Write the password.' : undefined}>
          {({ id, describedBy, invalid }) => (
            <Input
              id={id}
              ref={passwordRef}
              type="password"
              value={password}
              onChange={event => setPassword(event.target.value)}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              aria-required="true"
              autoComplete="off"
            />
          )}
        </Field>
      </div>
      <p className="flex items-start gap-2 text-2xs leading-4 text-fg-3">
        <Info className="mt-px size-3 shrink-0 text-fg-4" />
        <span>
          The instance needs <span className="font-mono text-fg-2">general.api</span> with users in its config. The
          password is used once, by the Studio server, to get a token from the instance: it is not stored anywhere, and
          this field is emptied as soon as it is sent.
        </span>
      </p>
      {failure && (
        <p role="alert" className="rounded-control border border-line bg-error-soft px-3 py-2 text-xs text-error">
          {failure}
        </p>
      )}
      <div className="flex justify-end">
        <Button type="submit" variant="primary" icon={<PlugZap />} loading={busy}>
          Connect
        </Button>
      </div>
    </form>
  );
}

function ReadOnlyNote({ className }: { className?: string }) {
  return (
    <ul className={cn('flex flex-col gap-2 text-xs text-fg-2', className)}>
      <li className="flex items-start gap-2">
        <Eye className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
        <span>
          <strong className="font-medium text-fg">Read only.</strong> It does not start, stop, retry or change anything
          on the instance: it reads the states its API reports, every 2 seconds.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <Info className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
        <span>
          Only states the engine reported are shown. A process its API does not list has no state; a status it does not
          explain is unknown; once the connection is lost, nothing is shown as current.
        </span>
      </li>
      <li className="flex items-start gap-2">
        <Network className="mt-0.5 size-3.5 shrink-0 text-fg-3" />
        <span>Chains of this project are drawn with their graph. A chain of another plan is listed without one.</span>
      </li>
    </ul>
  );
}

function ConnectCard({ watch }: { watch: EngineWatch | null }) {
  return (
    <Card>
      <CardHeader
        icon={<Cable />}
        title="Connect to a running instance"
        description="An instance of this project already running with its HTTP API, on this machine."
      />
      <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-8 border-t border-line px-4 py-4">
        <ConnectForm key={watch?.target ?? ''} previous={watch?.target} />
        <div className="flex flex-col gap-3 border-l border-line pl-8">
          <span className="text-xs font-medium text-fg-2">What this is, and what it is not</span>
          <ReadOnlyNote />
        </div>
      </div>
    </Card>
  );
}

function LostBanner({ watch }: { watch: EngineWatch }) {
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 rounded-control border border-[color-mix(in_srgb,var(--rs-warning)_30%,transparent)] bg-warning-soft px-3 py-2.5 text-xs text-fg-2"
    >
      <Unplug className="mt-px size-3.5 shrink-0 text-warning" />
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span>
          <strong className="font-medium text-fg">Not connected{watch.target ? ` to ${watch.target}` : ''}.</strong>{' '}
          {watch.error}
        </span>
        <span className="text-fg-3">
          {watch.readAt ? `Last read at ${clock(watch.readAt)}. ` : ''}
          {watch.chains.length
            ? `The ${watch.chains.length} chain${watch.chains.length === 1 ? '' : 's'} it had are not shown: their states are no longer current.`
            : ''}{' '}
          Connect again below: the password is asked again, as it is never kept.
        </span>
      </div>
    </div>
  );
}

// ───────────────────────────── Connected ─────────────────────────────

function ConnectedBar({ watch }: { watch: EngineWatch }) {
  const now = useNow(true);
  const since = ago(watch.readAt, now);
  const late = watch.readAt ? (now - Date.parse(watch.readAt)) / 1000 > LATE_S : true;
  const [busy, setBusy] = useState(false);
  return (
    <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
      <span className="flex items-center gap-2 text-xs text-fg-2">
        <StatusDot status="running" label={null} size="sm" />
        <span>Connected to</span>
        <span className="font-mono text-[11.5px] text-fg">{watch.target}</span>
      </span>
      <span className={cn('tabular flex items-center gap-1.5 text-xs', late ? 'text-warning' : 'text-fg-3')}>
        <RefreshCw className="size-3" />
        {since ? `read ${since} ago` : 'not read yet'}
        {late && since ? ' · the states may not be current' : ''}
      </span>
      <span className="text-xs text-fg-3">
        {watch.chains.length} chain{watch.chains.length === 1 ? '' : 's'}
      </span>
      <Badge tone="outline" icon={<Eye />}>
        read only
      </Badge>
      <div className="flex-1" />
      <Button
        size="sm"
        icon={<Unplug />}
        loading={busy}
        onClick={() => {
          setBusy(true);
          void useWatchStore
            .getState()
            .disconnect()
            .finally(() => setBusy(false));
        }}
      >
        Disconnect
      </Button>
    </Card>
  );
}

function ChainStatusPill({ chain }: { chain: WatchedChain }) {
  const view = chainStatusView(chain);
  const pill = (
    <Badge tone={view.tone} className="gap-1.5 pl-1.5">
      <StatusDot status={view.dot} label={null} size="xs" />
      {view.label}
    </Badge>
  );
  return view.reason ? <Tooltip content={view.reason}>{pill}</Tooltip> : pill;
}

/** `CHAIN__PROCESS`: the rows of a for_each, which the engine runs as a chain of their own. */
function rowsOf(id: string, known: Set<string>): { chain: string; process: string } | null {
  const at = id.indexOf('__');
  if (at <= 0) return null;
  const chain = id.slice(0, at);
  return known.has(chain) ? { chain, process: id.slice(at + 2) } : null;
}

function ChainList({ chains, selected }: { chains: WatchedChain[]; selected: string | undefined }) {
  const project = useChains();
  const known = useMemo(() => new Set(project.map(chain => chain.id)), [project]);
  return (
    <Card className="flex min-h-0 flex-col overflow-hidden">
      <CardHeader title="Chains" description="As its API reports them, in its order." />
      {chains.length === 0 ? (
        <p className="border-t border-line px-4 py-3 text-xs text-fg-3">The instance reports no chains.</p>
      ) : (
        <ul className="min-h-0 overflow-auto border-t border-line" aria-label="Chains of the instance">
          {chains.map(chain => {
            const rows = rowsOf(chain.id, known);
            const inProject = known.has(chain.id);
            const active = chain.id === selected;
            return (
              <li key={chain.id} className="border-b border-line last:border-b-0">
                <a
                  href={paths.watch(chain.id)}
                  aria-current={active ? 'true' : undefined}
                  className={cn(
                    'flex flex-col gap-1 px-4 py-2 transition-colors hover:bg-tile/70',
                    active && 'bg-accent-soft hover:bg-accent-soft'
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="min-w-0 flex-1 truncate font-mono text-[11.5px] text-fg">{chain.id}</span>
                    <ChainStatusPill chain={chain} />
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-2xs text-fg-3">
                    <span className="min-w-0 flex-1 truncate">
                      {rows
                        ? `Rows of ${rows.chain} › ${rows.process}`
                        : !inProject
                          ? 'Not in this project'
                          : (chain.name ?? `${chain.processes.length} processes`)}
                    </span>
                    <span className="tabular shrink-0">
                      {chain.started_at ? `started ${clock(chain.started_at)}` : 'not started'}
                    </span>
                  </span>
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

class CanvasBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

interface ProcessRow {
  id: string;
  /** What the API said, as it said it (undefined: it did not list the process). */
  engine?: string;
  state?: ProcessRunState;
  /** False for a process the API lists that the project's chain does not have. */
  inGraph: boolean;
}

function processRows(chain: WatchedChain, graphIds: string[] | null): ProcessRow[] {
  const reported = new Map(chain.processes.map(process => [process.id, process]));
  const rows: ProcessRow[] = [];
  const seen = new Set<string>();
  for (const id of graphIds ?? []) {
    seen.add(id);
    const process = reported.get(id);
    rows.push(
      process
        ? { id, engine: process.status, state: mapWatchedProcess(process, chain), inGraph: true }
        : { id, inGraph: true }
    );
  }
  for (const process of chain.processes) {
    if (seen.has(process.id)) continue;
    rows.push({
      id: process.id,
      engine: process.status,
      state: mapWatchedProcess(process, chain),
      inGraph: graphIds === null
    });
  }
  return rows;
}

function ProcessTable({ chain, graphIds }: { chain: WatchedChain; graphIds: string[] | null }) {
  const rows = useMemo(() => processRows(chain, graphIds), [chain, graphIds]);
  const now = Date.now();
  if (!rows.length) return <p className="px-4 py-3 text-xs text-fg-3">The API lists no processes for this chain.</p>;
  return (
    <Table aria-label={`Processes of ${chain.id}`}>
      <THead>
        <tr>
          <Th>Process</Th>
          <Th>Engine says</Th>
          <Th>Shown as</Th>
          <Th>Started</Th>
          <Th>Duration</Th>
          <Th>Why</Th>
        </tr>
      </THead>
      <TBody>
        {rows.map(row => (
          <Tr key={row.id}>
            <Td mono className="text-fg">
              {row.id}
              {!row.inGraph && (
                <span className="ml-2 font-sans text-2xs text-fg-3">not in the chain as it is here</span>
              )}
            </Td>
            <Td mono>{row.engine ?? <span className="text-fg-3">—</span>}</Td>
            <Td>
              {row.state ? (
                <span className="flex items-center gap-1.5">
                  <StatusDot status={row.state.status} label={null} size="xs" />
                  {processStatusLabel[row.state.status]}
                </span>
              ) : (
                <span className="text-fg-3">No state</span>
              )}
            </Td>
            <Td className="tabular whitespace-nowrap">{clock(row.state?.startedAt)}</Td>
            <Td className="tabular whitespace-nowrap">
              {row.state?.startedAt && (row.state.endedAt || row.state.status === 'running')
                ? (durationOf(row.state.startedAt, row.state.endedAt, now) ?? '—')
                : '—'}
            </Td>
            <Td className="max-w-[320px] truncate text-fg-3">
              {row.state ? (reasonText(row.state.reason) ?? '—') : 'Its API did not list this process.'}
            </Td>
          </Tr>
        ))}
      </TBody>
    </Table>
  );
}

function ChainDetail({ chain }: { chain: WatchedChain }) {
  const editor = useChainEditor(chain.id);
  const graph = editor?.graph ?? null;
  const overlay = useMemo(() => (graph ? watchOverlay(chain, graph) : null), [chain, graph]);
  const graphIds = useMemo(
    () => (graph ? graph.nodes.flatMap(node => (node.kind === 'process' && !node.parent ? [node.id] : [])) : null),
    [graph]
  );
  const view = chainStatusView(chain);
  const unlisted = graphIds ? graphIds.filter(id => !chain.processes.some(p => p.id === id)).length : 0;
  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card className="flex flex-col gap-2 px-4 py-3">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <span className="truncate font-mono text-[13px] font-semibold text-fg">{chain.id}</span>
          <ChainStatusPill chain={chain} />
          <span className="text-xs text-fg-3">
            engine status <span className="font-mono text-fg-2">{chain.status}</span>
          </span>
          {chain.started_at && (
            <span className="text-xs text-fg-3">
              Started <span className="tabular text-fg-2">{clock(chain.started_at)}</span>
            </span>
          )}
          {chain.ended_at && (
            <span className="text-xs text-fg-3">
              Ended <span className="tabular text-fg-2">{clock(chain.ended_at)}</span>
            </span>
          )}
          <div className="flex-1" />
          {editor && (
            <Button size="sm" icon={<Network />} onClick={() => navigate(paths.chain(chain.id))}>
              Open chain
            </Button>
          )}
        </div>
        {(chain.name || view.reason) && (
          <p className="text-xs text-fg-3">{[chain.name, view.reason].filter(Boolean).join(' · ')}</p>
        )}
      </Card>
      <Card className="relative h-[440px] overflow-hidden">
        {editor && overlay ? (
          <div className="h-full">
            <CanvasBoundary fallback={<EmptyState compact icon={<Network />} title="The graph could not be drawn" />}>
              <ChainCanvas chainId={chain.id} readOnly overlay={overlay} overlayNote={null} />
            </CanvasBoundary>
            <div className="pointer-events-none absolute left-3 top-3 flex items-center gap-2 rounded-control border border-line bg-card/90 px-2.5 py-1 text-2xs text-fg-3">
              <Eye className="size-3" />
              States read from the instance · the chain as it is in this project
              {unlisted > 0 && ` · ${unlisted} process${unlisted === 1 ? '' : 'es'} not listed by its API: no state`}
            </div>
          </div>
        ) : (
          <EmptyState
            icon={<Network />}
            title="Not in this project"
            description={`The instance runs a chain ${chain.id} that this project's plan does not have (another plan, or the rows of a for_each): its processes are listed below, without a graph.`}
            className="h-full"
          />
        )}
      </Card>
      <Card className="overflow-hidden">
        <CardHeader
          title="Processes"
          description="The engine's word for each process, and how the Studio shows it. Processes its API does not list have no state."
        />
        <div className="border-t border-line">
          <ProcessTable chain={chain} graphIds={graphIds} />
        </div>
      </Card>
    </div>
  );
}

function Connected({ watch, chain }: { watch: EngineWatch; chain: string | undefined }) {
  const selected = watch.chains.find(item => item.id === chain) ?? watch.chains[0];
  return (
    <>
      <ConnectedBar watch={watch} />
      <div className="grid grid-cols-[340px_minmax(0,1fr)] items-start gap-5">
        <ChainList chains={watch.chains} selected={selected?.id} />
        {selected ? (
          <ChainDetail chain={selected} />
        ) : (
          <Card>
            <EmptyState icon={<Binoculars />} title="No chains" description="The instance reports no chains." />
          </Card>
        )}
      </div>
    </>
  );
}

// ───────────────────────────── Page ─────────────────────────────

export function WatchPage({ chain }: { chain?: string }) {
  const status = useWatchStore(s => s.status);
  const error = useWatchStore(s => s.error);
  const watch = useWatchStore(s => s.watch);
  const connected = watch?.connected === true;

  useEffect(() => {
    void useWatchStore.getState().load();
  }, []);
  // The server reads the instance every 2 s but only pushes a change: ask for the state to keep "read … ago" true.
  useEffect(() => {
    if (!connected) return;
    const timer = setInterval(() => void useWatchStore.getState().load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [connected]);

  return (
    <Page>
      <PageHeader
        title="Watch"
        description="A read-only view of an instance of this project that is already running, through its HTTP API."
      />
      {status === 'idle' || (status === 'loading' && !watch) ? (
        <Card className="flex flex-col gap-2 p-4">
          <Skeleton className="h-8" />
          <Skeleton className="h-40" />
        </Card>
      ) : status === 'error' && !watch ? (
        <Card>
          <EmptyState
            tone="error"
            icon={<TriangleAlert />}
            title="The watch could not be read"
            description={error}
            actions={<Button onClick={() => void useWatchStore.getState().load()}>Try again</Button>}
          />
        </Card>
      ) : connected && watch ? (
        <Connected watch={watch} chain={chain} />
      ) : (
        <>
          {watch?.error && <LostBanner watch={watch} />}
          <ConnectCard watch={watch} />
        </>
      )}
    </Page>
  );
}
