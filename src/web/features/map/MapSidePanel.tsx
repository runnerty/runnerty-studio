/** The side panel of the map: the selected chain's summary, what it waits for and what waits for it, its actions. */
import type { ReactNode } from 'react';
import { ArrowLeftToLine, ArrowRightFromLine, CopyPlus, ExternalLink, PencilLine, Play, Trash2, X } from 'lucide-react';
import { LevelIcon } from '../../app/diagnostics.tsx';
import { navigate, paths } from '../../app/router.ts';
import { useT } from '../../i18n/index.ts';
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
  const t = useT('map');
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
        {edge.rows && <span className="shrink-0 text-2xs text-cyan">{t('edge.rows')}</span>}
        {!edge.known && <span className="shrink-0 text-2xs text-error">{t('edge.unknown')}</span>}
      </button>
      {!edge.known && (
        <p className="mt-1 px-1 text-2xs leading-4 text-error/90">
          {edge.problem ??
            (edge.process
              ? t('edge.noProcess', { chain: edge.from, process: edge.process })
              : t('edge.notInPlan', { chain: edge.from }))}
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
  const t = useT('map');
  const common = useT('common');
  const ids = new Set(data.chains.map(c => c.id));
  if (!chain) {
    const by = data.edges.filter(e => e.from === unknown);
    return (
      <aside
        aria-label={t('node.unknown', { chain: unknown ?? '' })}
        className="flex w-[320px] shrink-0 flex-col overflow-y-auto rounded-card border border-line bg-card"
      >
        <header className="flex items-start gap-2 px-4 pt-3.5 pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="truncate font-mono text-sm font-semibold text-fg">{unknown}</h2>
            <p className="mt-0.5 text-xs text-error">{t('panel.notInPlan')}</p>
          </div>
          <IconButton label={common('action.close')} size="sm" icon={<X />} onClick={onClose} />
        </header>
        <Section title={t('panel.namedIn')}>
          <ul className="flex flex-col gap-1.5">
            {by.map(edge => (
              <EdgeRow key={edge.id} chain={edge.to} edge={edge} known onSelect={onSelect} />
            ))}
          </ul>
          <p className="text-2xs leading-4 text-fg-3">{t('panel.unknownHint')}</p>
        </Section>
      </aside>
    );
  }

  const after = data.edges.filter(e => e.to === chain.id);
  const next = data.edges.filter(e => e.from === chain.id && e.to !== chain.id);
  const p = chain.problems;
  return (
    <aside
      aria-label={t('node.chain', { chain: chain.id })}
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
        <IconButton label={common('action.close')} size="sm" icon={<X />} onClick={onClose} />
      </header>
      <div className="flex flex-wrap gap-1.5 px-4 pb-3.5">
        <Button size="sm" variant="primary" icon={<ExternalLink />} onClick={() => navigate(paths.chain(chain.id))}>
          {common('action.open')}
        </Button>
        <Button size="sm" icon={<Play />} onClick={() => openRunDialog(chain.id)}>
          {t('panel.run')}
        </Button>
        <IconButton
          label={t('panel.rename')}
          variant="ghost"
          size="sm"
          icon={<PencilLine />}
          onClick={() => void openRenameChain(chain.id)}
        />
        <IconButton
          label={t('panel.duplicate')}
          variant="ghost"
          size="sm"
          icon={<CopyPlus />}
          onClick={() => void openDuplicateChain(chain.id)}
        />
        <IconButton
          label={t('panel.delete')}
          variant="ghost"
          size="sm"
          icon={<Trash2 />}
          className="hover:text-error"
          onClick={() => void openDeleteChain(chain.id)}
        />
      </div>

      <Section title={t('panel.howItStarts')}>
        <ul className="flex flex-col gap-1">
          {chain.starts.map((start, index) => (
            <li key={index} className="flex min-w-0 items-center gap-2">
              <StartIcon kind={start.kind} />
              <span className="min-w-0 break-words font-mono text-[11px] text-fg-2">
                {start.kind === 'manual' ? t('node.onDemand') : start.text}
              </span>
            </li>
          ))}
        </ul>
        {chain.iterable && (
          <p className="text-2xs leading-4 text-fg-3">
            {t.rich('panel.legacyIterable', {
              mode: chain.iterable.mode,
              source: `${chain.iterable.source ?? '?'}${chain.iterable.process ? ` › ${chain.iterable.process}` : ''}`,
              code: text => <span className="font-mono text-fg-2">{text}</span>
            })}
          </p>
        )}
      </Section>

      <Section title={t('panel.startsAfter')}>
        {after.length ? (
          <ul className="flex flex-col gap-1.5">
            {after.map(edge => (
              <EdgeRow key={edge.id} chain={edge.from} edge={edge} known={ids.has(edge.from)} onSelect={onSelect} />
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-fg-3">
            <ArrowLeftToLine className="size-3.5" aria-hidden="true" /> {t('panel.noDepends')}
          </p>
        )}
      </Section>

      <Section title={t('panel.startsNext')}>
        {next.length ? (
          <ul className="flex flex-col gap-1.5">
            {next.map(edge => (
              <EdgeRow key={edge.id} chain={edge.to} edge={edge} known onSelect={onSelect} />
            ))}
          </ul>
        ) : (
          <p className="flex items-center gap-1.5 text-xs text-fg-3">
            <ArrowRightFromLine className="size-3.5" aria-hidden="true" /> {t('panel.nothingWaits')}
          </p>
        )}
      </Section>

      <Section title={t('panel.details')}>
        <Fact label={t('panel.file')}>
          <span className="font-mono text-[11px]">{chain.fileId}</span>
        </Fact>
        <Fact label={t('panel.state')}>
          {chain.fileState === 'new'
            ? t('panel.stateNew')
            : chain.fileState === 'modified'
              ? t('panel.stateUnsaved')
              : chain.disabled
                ? t('panel.stateDisabled')
                : t('panel.stateSaved')}
        </Fact>
        <Fact label={t('panel.queue')}>{chain.queue ? <Badge mono>{chain.queue}</Badge> : '—'}</Fact>
        {chain.namespace && (
          <Fact label={t('panel.namespace')}>
            <Badge mono>{chain.namespace}</Badge>
          </Fact>
        )}
        <Fact label={t('panel.processes')}>{chain.processes}</Fact>
        <Fact label={t('panel.problems')}>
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
            t('panel.none')
          )}
        </Fact>
      </Section>

      <Section title={t('panel.tests', { count: chain.tests.length })}>
        {chain.tests.length ? (
          <ul className="flex flex-col gap-1">
            {chain.tests.map(test => (
              <li key={test} className="truncate font-mono text-[11px] text-fg-2" title={test}>
                {test}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-fg-3">{t('panel.noTests')}</p>
        )}
      </Section>
    </aside>
  );
}
