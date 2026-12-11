import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Copy, FileJson, Info, PencilLine, Plus } from 'lucide-react';
import {
  chainIdProblem,
  createChain,
  duplicateChain,
  findChain,
  kebabOf,
  type ChainTemplate,
  type ProjectOperationResult
} from '../../../shared/model/index.ts';
import { Button, Dialog, Field, Input, cn } from '../../ui/index.ts';
import { useProjectModel } from '../chain-editor/useChainEditor.ts';

export type ChainFormMode = 'create' | 'duplicate' | 'rename';

export interface ChainFormValues {
  id: string;
  name: string;
  template: ChainTemplate;
  /** The file path the user typed; null = the default (next to the other chain files). */
  filePath: string | null;
}

export const emptyForm: ChainFormValues = { id: '', name: '', template: 'empty', filePath: null };

/** A stand-in id to learn where a new chain would go while the id typed is not valid yet. */
const STAND_IN = 'STUDIO_NEW_CHAIN_PREVIEW';

interface Placement {
  /** The chain goes into the plan itself (the plan holds its chains inline). */
  inline: boolean;
  /** The default file of the new chain (relative to the project). */
  defaultPath?: string;
  /** What the plan gets: the `chain_path` as written. */
  chainPath?: string;
  /** The plan file. */
  planFile?: string;
  /** Why the path typed cannot be used. */
  pathError?: string;
  /** Why the operation cannot be done at all (no plan, no executor…), whatever the id. */
  blocked?: string;
}

function placementOf(result: ProjectOperationResult, typedPath: string | null, id: string): Placement {
  if (!result.ok) {
    if (result.reason === 'invalid-value' && typedPath !== null) return { inline: false, pathError: result.message };
    if (result.reason === 'invalid-id' || result.reason === 'duplicate-id') return { inline: false };
    return { inline: false, blocked: result.message };
  }
  const created = result.create?.[0];
  const planEdit = result.preview.find(p => p.what === 'chain_path' || p.what === 'chain in the plan');
  if (!created) return { inline: true, planFile: planEdit?.fileId };
  let defaultPath = created.fileId;
  if (id === STAND_IN) {
    const folder = created.fileId.includes('/') ? created.fileId.slice(0, created.fileId.lastIndexOf('/') + 1) : '';
    defaultPath = `${folder}<id>.json`;
  }
  return {
    inline: false,
    defaultPath,
    chainPath: planEdit?.what === 'chain_path' ? planEdit.after : undefined,
    planFile: planEdit?.fileId
  };
}

/**
 * The form of a new chain, a copy or a new id: the id checked as you type (as the engine reads ids), and for a
 * new file where it goes. Resolves the values; the caller runs the operation and shows its preview.
 */
export function ChainFormDialog({
  mode,
  chainId,
  initial,
  onDone
}: {
  mode: ChainFormMode;
  /** The chain duplicated or renamed. */
  chainId?: string;
  initial: ChainFormValues;
  onDone: (values: ChainFormValues | null) => void;
}) {
  const project = useProjectModel();
  const [open, setOpen] = useState(true);
  const [values, setValues] = useState<ChainFormValues>(initial);
  const [touchedId, setTouchedId] = useState(initial.id !== '' && mode !== 'rename');
  const source = chainId ? findChain(project, chainId) : undefined;

  const finish = (value: ChainFormValues | null) => {
    setOpen(false);
    onDone(value);
  };

  const id = values.id.trim();
  const idProblem = useMemo(() => {
    if (mode === 'rename' && id === chainId) return 'This is its id now: type a new one.';
    return chainIdProblem(project, id, mode === 'rename' ? chainId : undefined);
  }, [project, id, mode, chainId]);

  const placement = useMemo<Placement | null>(() => {
    if (mode === 'rename') return null;
    const valid = !idProblem;
    const asId = valid ? id : STAND_IN;
    const filePath = values.filePath ?? undefined;
    const result =
      mode === 'create'
        ? createChain(project, { id: asId, template: values.template, filePath })
        : duplicateChain(project, chainId ?? '', { id: asId, filePath });
    const place = placementOf(result, values.filePath, asId);
    if (!valid) {
      const name = kebabOf(id || 'new-chain');
      if (place.defaultPath) place.defaultPath = place.defaultPath.replace('<id>', name);
      if (place.chainPath && values.filePath === null)
        place.chainPath = place.chainPath.replace(kebabOf(STAND_IN), name);
    }
    return place;
  }, [mode, project, idProblem, id, values.template, values.filePath, chainId]);

  const showIdError = touchedId && id !== '' ? idProblem : null;
  const canSubmit = !idProblem && !placement?.pathError && !placement?.blocked;
  const submit = () => {
    setTouchedId(true);
    if (canSubmit) finish({ ...values, id, name: values.name.trim() });
  };

  const title = mode === 'create' ? 'New chain' : mode === 'duplicate' ? `Duplicate ${chainId}` : `Rename ${chainId}`;
  const description =
    mode === 'create'
      ? 'A chain of its own, added to the plan. You see every change before it is applied.'
      : mode === 'duplicate'
        ? 'The same processes under a new id, in a file of its own.'
        : 'Changes its id and every place that names it: other chains and tests.';
  const icon = mode === 'create' ? <Plus /> : mode === 'duplicate' ? <Copy /> : <PencilLine />;
  const fileOfSource = source?.fileId;

  return (
    <Dialog
      open={open}
      onOpenChange={next => !next && finish(null)}
      title={title}
      description={description}
      icon={icon}
      size="md"
      footer={
        <>
          <Button onClick={() => finish(null)}>Cancel</Button>
          <Button variant="primary" type="submit" form="chain-form" disabled={touchedId && !canSubmit}>
            Review changes
          </Button>
        </>
      }
    >
      <form
        id="chain-form"
        className="flex flex-col gap-4 pt-1"
        onSubmit={event => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          label={mode === 'rename' ? 'New id' : 'Id'}
          error={showIdError}
          hint={
            showIdError
              ? undefined
              : mode === 'rename'
                ? 'Written in depends_chains of other chains and in tests: they change with it.'
                : 'Letters, digits, _ and -, as in NIGHTLY_EXPORT. Tests name it as CHAIN/PROCESS.'
          }
        >
          {ids => (
            <Input
              id={ids.id}
              aria-describedby={ids.describedBy}
              aria-invalid={ids.invalid}
              aria-required="true"
              mono
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="NIGHTLY_EXPORT"
              value={values.id}
              onChange={event => {
                setValues(v => ({ ...v, id: event.target.value }));
                setTouchedId(true);
              }}
              onFocus={event => mode !== 'create' && event.currentTarget.select()}
            />
          )}
        </Field>

        {mode === 'create' && (
          <>
            <Field label="Name" hint="Optional: one line that says what it does.">
              {ids => (
                <Input
                  id={ids.id}
                  aria-describedby={ids.describedBy}
                  autoComplete="off"
                  placeholder="Nightly export of orders"
                  value={values.name}
                  onChange={event => setValues(v => ({ ...v, name: event.target.value }))}
                />
              )}
            </Field>
            <fieldset className="flex flex-col gap-1.5">
              <legend className="mb-1.5 text-xs font-medium text-fg-2">Start from</legend>
              <div role="radiogroup" aria-label="Template" className="grid grid-cols-2 gap-2">
                <TemplateCard
                  selected={values.template === 'empty'}
                  onSelect={() => setValues(v => ({ ...v, template: 'empty' }))}
                  title="Empty"
                  description="One process to start from."
                  picture={<TemplatePicture steps={1} />}
                />
                <TemplateCard
                  selected={values.template === 'sequence'}
                  onSelect={() => setValues(v => ({ ...v, template: 'sequence' }))}
                  title="Sequence"
                  description="Two steps that run one after the other."
                  picture={<TemplatePicture steps={2} numbered />}
                />
              </div>
            </fieldset>
          </>
        )}

        {placement && placement.blocked && (
          <p className="rounded-control border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-warning">
            {placement.blocked}
          </p>
        )}

        {placement && !placement.blocked && placement.inline && (
          <Note>
            The plan holds its chains inline: the {mode === 'create' ? 'new chain' : 'copy'} goes into{' '}
            <span className="font-mono text-fg-2">{placement.planFile ?? 'the plan'}</span>.
          </Note>
        )}

        {placement && !placement.blocked && !placement.inline && (
          <Field
            label="File"
            error={placement.pathError}
            hint={
              placement.pathError ? undefined : (
                <>
                  Relative to the project.
                  {placement.chainPath && placement.planFile && (
                    <>
                      {' '}
                      {placement.planFile} gets <span className="font-mono">"chain_path": "{placement.chainPath}"</span>
                      .
                    </>
                  )}
                  {values.filePath !== null && (
                    <>
                      {' '}
                      <button
                        type="button"
                        className="text-fg-2 underline decoration-line-strong underline-offset-2 hover:text-fg"
                        onClick={() => setValues(v => ({ ...v, filePath: null }))}
                      >
                        Use the default
                      </button>
                    </>
                  )}
                </>
              )
            }
          >
            {ids => (
              <Input
                id={ids.id}
                aria-describedby={ids.describedBy}
                aria-invalid={ids.invalid}
                aria-required="true"
                mono
                icon={<FileJson />}
                autoComplete="off"
                spellCheck={false}
                value={values.filePath ?? placement.defaultPath ?? ''}
                onChange={event => setValues(v => ({ ...v, filePath: event.target.value }))}
              />
            )}
          </Field>
        )}

        {mode === 'duplicate' && (
          <Note>
            Triggers, deadlines and depends_chains are not copied, so the copy does not start by itself. Its name gets
            “(copy)”.
          </Note>
        )}
        {mode === 'rename' && fileOfSource && (
          <Note>
            The file keeps its name: <span className="font-mono text-fg-2">{fileOfSource}</span>.
          </Note>
        )}
        <p className="text-2xs text-fg-3">Nothing is written to disk until you save.</p>
      </form>
    </Dialog>
  );
}

function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs leading-relaxed text-fg-3">
      <Info className="mt-0.5 size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

function TemplateCard({
  selected,
  onSelect,
  title,
  description,
  picture
}: {
  selected: boolean;
  onSelect: () => void;
  title: string;
  description: string;
  picture: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      onKeyDown={event => {
        if (
          event.key === 'ArrowLeft' ||
          event.key === 'ArrowRight' ||
          event.key === 'ArrowUp' ||
          event.key === 'ArrowDown'
        ) {
          event.preventDefault();
          const radios = [
            ...(event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role=radio]') ?? [])
          ];
          // ← and ↑ go back, → and ↓ forward (wrapping), as in a radio group.
          const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
          const next = radios[(radios.indexOf(event.currentTarget) + step + radios.length) % radios.length];
          next?.focus();
          next?.click();
        }
      }}
      tabIndex={selected ? 0 : -1}
      className={cn(
        'flex flex-col gap-2 rounded-control border p-2.5 text-left transition-colors duration-(--rs-fast)',
        selected ? 'border-accent-line bg-accent-soft' : 'border-line bg-tile hover:border-line-strong'
      )}
    >
      <span className="flex h-12 items-center justify-center rounded-[6px] border border-line bg-canvas">
        {picture}
      </span>
      <span>
        <span className="block text-xs font-medium text-fg">{title}</span>
        <span className={cn('block text-2xs', selected ? 'text-fg-2' : 'text-fg-3')}>{description}</span>
      </span>
    </button>
  );
}

/** A tiny drawing of a template: the start, then one block, or numbered steps in a lane. */
function TemplatePicture({ steps, numbered }: { steps: number; numbered?: boolean }) {
  const width = 40 + steps * 52;
  return (
    <svg width={width} height="30" viewBox={`0 0 ${width} 30`} aria-hidden="true">
      <circle
        cx="10"
        cy="15"
        r="5"
        fill="none"
        stroke="color-mix(in srgb, var(--rs-ink) 45%, transparent)"
        strokeWidth="1.2"
      />
      {numbered && (
        <rect
          x="27"
          y="2"
          width={steps * 52 + 2}
          height="26"
          rx="5"
          fill="color-mix(in srgb, var(--rs-ink) 3%, transparent)"
          stroke="var(--rs-line-strong)"
          strokeDasharray="2 2"
        />
      )}
      {Array.from({ length: steps }, (_, i) => {
        const x = 32 + i * 52;
        return (
          <g key={i}>
            <line
              x1={i === 0 ? 15 : x - 12}
              y1="15"
              x2={x}
              y2="15"
              stroke={numbered && i > 0 ? 'color-mix(in srgb, var(--rs-ink) 70%, transparent)' : 'var(--rs-edge)'}
              strokeWidth={numbered && i > 0 ? 1.6 : 1}
            />
            <rect x={x} y="7" width="40" height="16" rx="4" fill="var(--rs-tile-hover)" stroke="var(--rs-line-focus)" />
            {numbered ? (
              <text
                x={x + 6}
                y="18.5"
                fontSize="8"
                fill="color-mix(in srgb, var(--rs-ink) 60%, transparent)"
                fontFamily="var(--rs-font-mono)"
              >
                {i + 1}
              </text>
            ) : null}
            <rect
              x={x + (numbered ? 14 : 7)}
              y="13"
              width={numbered ? 20 : 26}
              height="3"
              rx="1.5"
              fill="color-mix(in srgb, var(--rs-ink) 30%, transparent)"
            />
          </g>
        );
      })}
    </svg>
  );
}
