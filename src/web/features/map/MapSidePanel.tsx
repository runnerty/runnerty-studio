/** The side panel of the map: the selected chain's summary, what it waits for and what waits for it, its actions. */
import type { ReactNode } from 'react';
import { ArrowLeftToLine, ArrowRightFromLine, CopyPlus, ExternalLink, PencilLine, Play, Trash2, X } from 'lucide-react';
import { LevelIcon } from '../../app/diagnostics.tsx';
import { navigate, paths } from '../../app/router.ts';
import { Badge, Button, IconButton, cn } from '../../ui/index.ts';
import { openRunDialog } from '../run/index.ts';
import { openDeleteChain, openDuplicateChain, openRenameChain } from '../chain-actions/index.ts';
import { ChainDots, StartIcon } from './nodes.tsx';
import { unknownKey } from './model.ts';
import type { MapChain, MapData, MapEdge } from './model.ts';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-1.5 border-t border-line px-4 py-3">
      <h3 className="text-2xs font-medium text-fg-3">{title}</h3>
      {children}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3 text-xs">
      <span className="shrink-0 text-fg-3">{label}</span>
      <span className="min-w-0 truncate text-right text-fg-2">{children}</span>
    </div>
  );
}

function EdgeRow({
  chain,
  edge,
  known,
  onSelect
}: {
  chain: string;
  edge: MapEdge;
  known: boolean;
  onSelect: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={() => onSelect(known ? chain : unknownKey(chain))}
        className={cn(
          'flex w-full min-w-0 items-center gap-2 rounded-control border px-2.5 py-1.5 text-left text-xs transition-colors',
          edge.known
            ? 'border-line bg-tile hover:border-line-strong'
            : 'border-error/40 bg-error-soft hover:border-error/70'
        )}
      >
        <span className="min-w-0 flex-1 truncate font-medium text-fg">{chain}</span>
        {edge.process && <span className="shrink-0 font-mono text-2xs text-fg-3">› {edge.process}</span>}
        {edge.rows && <span className="shrink-0 text-2xs text-cyan">rows</span>}
        {!edge.known && <span className="shrink-0 text-2xs text-error">unknown</span>}
      </button>
      {!edge.known && (
        <p className="mt-1 px-1 text-2xs leading-4 text-error/90">
          {edge.problem ??
            (edge.process
              ? `${edge.from} has no process ${edge.process} in its main chain.`
              : `${edge.from} is not a chain of the plan.`)}
        </p>
      )}
    </li>
  );
}

export function MapSidePanel({
  data,
  chain,
  unknown,
  onSelect,
  onClose
}: {
  data: MapData;
  chain?: MapChain;
  unknown?: string;
  onSelect: (id: string | undefined) => void;
  onClose: () => void;
}) {
  const ids = new Set(data.chains.map(c => c.id));
  if (!chain) {
    const by = data.edges.filter(e => e.from === unknown);
    return (
      <aside
        aria-label={`Unknown chain ${unknown}`}
        className="flex w-[320px] shrink-0 flex-col overflow-y-auto rounded-card border border-line bg-card"
      >
        <header className="flex items-start gap-2 px-4 pt-3.5 pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-mono text-sm font-semibold text-fg">{unknown}</h2>
            <p className="mt-0.5 text-xs text-error">Not a chain of the plan</p>
          </div>
          <IconButton label="Close" size="sm" icon={<X />} onClick={onClose} />
        </header>
        <Section title="Named in depends_chains of">
          <ul className="flex flex-col gap-1.5">
            {by.map(edge => (
              <EdgeRow key={edge.id} chain={edge.to} edge={edge} known onSelect={onSelect} />
            ))}
          </ul>
          <p className="text-2xs leading-4 text-fg-3">
            The engine answers unknown-chain: those chains never start. Fix the id there, or create the chain.
          </p>
        </Section>
      </aside>
    );
  }

  const after = data.edges.filter(e => e.to === chain.id);
  const next = data.edges.filter(e => e.from === chain.id && e.to !== chain.id);
  const p = chain.problems;
  return (
    <aside
      aria-label={`Chain ${chain.id}`}
      className="flex w-[320px] shrink-0 flex-col overflow-y-auto rounded-card border border-line bg-card"
    >
      <header className="flex items-start gap-2 px-4 pt-3.5 pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate text-sm font-semibold text-fg">{chain.id}</h2>
            <ChainDots chain={chain} />
          </div>
          {chain.name && <p className="mt-0.5 line-clamp-2 text-xs text-fg-3">{chain.name}</p>}
        </div>
        <IconButton label="Close" size="sm" icon={<X />} onClick={onClose} />
      </header>
      <div className="flex flex-wrap gap-1.5 px-4 pb-3.5">
        <Button size="sm" variant="primary" icon={<ExternalLink />} onClick={() => navigate(paths.chain(chain.id))}>
          Open
        </Button>
        <Button size="sm" icon={<Play />} onClick={() => openRunDialog(chain.id)}>
          Run…
        </Button>
        <IconButton
          label="Rename…"
          variant="ghost"
          size="sm"
          icon={<PencilLine />}
          onClick={() => void openRenameChain(chain.id)}
        />
        <IconButton
          label="Duplicate…"
          variant="ghost"
          size="sm"
          icon={<CopyPlus />}
          onClick={() => void openDuplicateChain(chain.id)}
        />
        <IconButton
          label="Delete…"
          variant="ghost"
          size="sm"
          icon={<Trash2 />}
          className="hover:text-error"
          onClick={() => void openDeleteChain(chain.id)}
        />
      </div>

      <Section title="How it starts">
        <ul className="flex flex-col gap-1">
          {chain.starts.map((start, index) => (
            <li key={index} className="flex min-w-0 items-center gap-2">
              <StartIcon kind={start.kind} />
              <span className="min-w-0 break-words font-mono text-[11px] text-fg-2">{start.text}</span>
            </li>
          ))}
        </ul>
        {chain.iterable && (
          <p className="text-2xs leading-4 text-fg-3">
            Legacy iterable chain ({chain.iterable.mode}): it runs once per row of{' '}
            <span className="font-mono text-fg-2">
              {chain.iterable.source ?? '?'}
              {chain.iterable.process ? ` › ${chain.iterable.process}` : ''}
            </span>
            .
          </p>
        )}
      </Section>

      <Section title="Starts after">
        {after.length ? (
          <ul className="flex flex-col gap-1.5">
            {after.map(edge => (
              <EdgeRow key={edge.id} chain={edge.from} edge={edge} known={ids.has(edge.from)} onSelect={onSelect} />
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-fg-3">
            <ArrowLeftToLine className="size-3.5" aria-hidden="true" /> No depends_chains
          </p>
        )}
      </Section>

      <Section title="Starts next">
        {next.length ? (
          <ul className="flex flex-col gap-1.5">
            {next.map(edge => (
              <EdgeRow key={edge.id} chain={edge.to} edge={edge} known onSelect={onSelect} />
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-fg-3">
            <ArrowRightFromLine className="size-3.5" aria-hidden="true" /> No chain waits for it
          </p>
        )}
      </Section>

      <Section title="Details">
        <Fact label="File">
          <span className="font-mono text-[11px]">{chain.fileId}</span>
        </Fact>
        <Fact label="State">
          {chain.fileState === 'new'
            ? 'new · not on disk yet'
            : chain.fileState === 'modified'
              ? 'unsaved changes'
              : chain.disabled
                ? 'disabled'
                : 'saved'}
        </Fact>
        <Fact label="Queue">{chain.queue ? <Badge mono>{chain.queue}</Badge> : '—'}</Fact>
        {chain.namespace && (
          <Fact label="Namespace">
            <Badge mono>{chain.namespace}</Badge>
          </Fact>
        )}
        <Fact label="Processes">{chain.processes}</Fact>
        <Fact label="Problems">
          {p && (p.error || p.warning || p.info) ? (
            <a href={paths.problems()} className="inline-flex items-center gap-2 hover:text-fg">
              {p.error > 0 && (
                <span className="flex items-center gap-1">
                  <LevelIcon level="error" className="size-3" />
                  {p.error}
                </span>
              )}
              {p.warning > 0 && (
                <span className="flex items-center gap-1">
                  <LevelIcon level="warning" className="size-3" />
                  {p.warning}
                </span>
              )}
              {p.info > 0 && (
                <span className="flex items-center gap-1">
                  <LevelIcon level="info" className="size-3" />
                  {p.info}
                </span>
              )}
            </a>
          ) : (
            'none'
          )}
        </Fact>
      </Section>

      <Section title={`Tests (${chain.tests.length})`}>
        {chain.tests.length ? (
          <ul className="flex flex-col gap-1">
            {chain.tests.map(test => (
              <li key={test} className="truncate font-mono text-[11px] text-fg-2" title={test}>
                {test}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-fg-3">No test runs it</p>
        )}
      </Section>
    </aside>
  );
}
