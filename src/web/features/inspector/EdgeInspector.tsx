import { ArrowRight, Trash2 } from 'lucide-react';
import { disconnect, setEdgeStatus, START_KEY, type GraphEdge } from '../../../shared/model/index.ts';
import { useT } from '../../i18n/index.ts';
import { Badge, Button, Chip } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { FormEnvProvider, Note } from '../forms/index.ts';
import { StatusSelect, statusHelp } from './conditions/ConditionBuilder.tsx';
import { Muted, ReadOnlyNote, Section } from './parts.tsx';

const KIND_TITLE = {
  start: 'edge.title.start',
  dependency: 'edge.title.dependency',
  sequence: 'edge.title.sequence',
  rows: 'edge.title.rows'
} as const;

/** An edge of the graph: source → target, its status, and what its flags mean, in words. */
export function EdgeInspector({ editor, edge }: { editor: ChainEditor; edge: GraphEdge }) {
  const t = useT('inspector');
  const label = (key: string) => {
    if (key === START_KEY) return t('edge.start');
    const node = editor.graph.nodes.find(candidate => candidate.key === key);
    return node && node.kind !== 'start' ? node.id : key;
  };
  const select = (key: string) =>
    editor.chain.id && useEditorSelection.getState().select(editor.chain.id, { kind: 'node', key });
  const notes: { tone: 'info' | 'warning'; text: string }[] = [];
  if (edge.kind === 'start') notes.push({ tone: 'info', text: t('edge.note.start', { target: label(edge.target) }) });
  if (edge.kind === 'sequence')
    notes.push({
      tone: 'info',
      text: t('edge.note.sequence')
    });
  if (edge.kind === 'rows')
    notes.push({
      tone: 'info',
      text: t('edge.note.rows', { target: label(edge.target), source: label(edge.source) })
    });
  if (edge.afterRows)
    notes.push({
      tone: 'info',
      text: t('edge.note.afterRows', { rows: (edge.rowsOf ?? []).join(', ') })
    });
  if (edge.ignored)
    notes.push({
      tone: 'warning',
      text: t('edge.note.ignored')
    });
  if (edge.opaque) notes.push({ tone: 'warning', text: t('edge.note.opaque') });
  if (edge.inCondition) notes.push({ tone: 'info', text: t('edge.note.inCondition', { target: label(edge.target) }) });
  const apply = (result: ReturnType<typeof disconnect>, label: string) => editor.apply(result, { label });
  const target = { source: edge.source, target: edge.target, ...(edge.path ? { path: edge.path } : {}) };
  const disabled = !editor.writable;

  return (
    <FormEnvProvider value={{ disabled, diagnostics: [] }}>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex flex-col gap-2 px-3.5 pt-3.5 pb-2.5">
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold text-fg">{t(KIND_TITLE[edge.kind])}</h2>
            {edge.status && edge.kind === 'dependency' && <Badge mono>${edge.status}</Badge>}
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <Chip className="min-w-0 font-mono" onClick={() => edge.source !== START_KEY && select(edge.source)}>
              {label(edge.source)}
            </Chip>
            <ArrowRight className="size-3.5 shrink-0 text-fg-3" role="img" aria-label={t('edge.to')} />
            <Chip className="min-w-0 font-mono" onClick={() => select(edge.target)}>
              {label(edge.target)}
            </Chip>
          </div>
        </div>
        {disabled && <ReadOnlyNote reason={editor.file.readOnlyReason ?? t('readOnly')} />}
        {edge.kind === 'dependency' && edge.status && (
          <Section title={t('edge.waitsUntil')}>
            {edge.editable && !edge.ignored ? (
              <div className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg-2">{label(edge.source)}</span>
                <StatusSelect
                  label={t('edge.status')}
                  value={edge.status}
                  onChange={status =>
                    apply(setEdgeStatus(editor.doc, target, status), t('edge.undoStatus', { status }))
                  }
                />
              </div>
            ) : (
              <p className="font-mono text-xs text-fg-2">{edge.status}</p>
            )}
            <Muted>{statusHelp(edge.status)}</Muted>
          </Section>
        )}
        {notes.length > 0 && (
          <Section title={t('edge.about')}>
            {notes.map(note => (
              <Note key={note.text} tone={note.tone}>
                {note.text}
              </Note>
            ))}
          </Section>
        )}
        {edge.kind === 'dependency' && edge.editable && (
          <Section title={t('edge.remove')}>
            <Muted>{t('edge.removeHelp', { target: label(edge.target), source: label(edge.source) })}</Muted>
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 />}
              disabled={disabled}
              className="self-start"
              onClick={() => {
                const result = apply(disconnect(editor.doc, target), t('edge.removeUndo'));
                if (result.ok && editor.chain.id) useEditorSelection.getState().clear(editor.chain.id);
              }}
            >
              {t('edge.delete')}
            </Button>
          </Section>
        )}
      </div>
    </FormEnvProvider>
  );
}
