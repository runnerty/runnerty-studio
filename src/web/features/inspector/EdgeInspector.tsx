import { ArrowRight, Trash2 } from 'lucide-react';
import { disconnect, setEdgeStatus, START_KEY, type GraphEdge } from '../../../shared/model/index.ts';
import { Badge, Button, Chip } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { useEditorSelection } from '../chain-editor/selection.ts';
import { FormEnvProvider, Note } from '../forms/index.ts';
import { STATUS_HELP, StatusSelect } from './conditions/ConditionBuilder.tsx';
import { Muted, ReadOnlyNote, Section } from './parts.tsx';

const KIND_TEXT: Record<GraphEdge['kind'], string> = {
  start: 'Start',
  dependency: 'Dependency',
  sequence: 'Sequence',
  rows: 'Rows'
};

/** An edge of the graph: source → target, its status, and what its flags mean, in words. */
export function EdgeInspector({ editor, edge }: { editor: ChainEditor; edge: GraphEdge }) {
  const label = (key: string) => {
    if (key === START_KEY) return 'Start';
    const node = editor.graph.nodes.find(candidate => candidate.key === key);
    return node && node.kind !== 'start' ? node.id : key;
  };
  const select = (key: string) =>
    editor.chain.id && useEditorSelection.getState().select(editor.chain.id, { kind: 'node', key });
  const notes: { tone: 'info' | 'warning'; text: string }[] = [];
  if (edge.kind === 'start')
    notes.push({ tone: 'info', text: `Start: ${label(edge.target)} waits for nothing, so it starts with the chain.` });
  if (edge.kind === 'sequence')
    notes.push({
      tone: 'info',
      text: 'Structural: derived from the order of the sequence. Each step runs after the previous one ends well.'
    });
  if (edge.kind === 'rows')
    notes.push({
      tone: 'info',
      text: `Rows: ${label(edge.target)} runs once per row of the data output of ${label(edge.source)}.`
    });
  if (edge.afterRows)
    notes.push({
      tone: 'info',
      text: `After rows: also waits for every row of ${(edge.rowsOf ?? []).join(', ')} (the engine's rule for the from process).`
    });
  if (edge.ignored)
    notes.push({
      tone: 'warning',
      text: 'Ignored by the engine: a second key of its object. Wrap the condition in ALL to make it count.'
    });
  if (edge.opaque)
    notes.push({ tone: 'warning', text: 'Legacy shape the engine does not read as written: edit it as JSON.' });
  if (edge.inCondition)
    notes.push({ tone: 'info', text: `Part of a condition: see Depends on of ${label(edge.target)}.` });
  const apply = (result: ReturnType<typeof disconnect>, label: string) => editor.apply(result, { label });
  const target = { source: edge.source, target: edge.target, ...(edge.path ? { path: edge.path } : {}) };
  const disabled = !editor.writable;

  return (
    <FormEnvProvider value={{ disabled, diagnostics: [] }}>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div className="flex flex-col gap-2 px-3.5 pt-3.5 pb-2.5">
          <div className="flex items-center gap-2">
            <h2 className="text-[13px] font-semibold text-fg">{KIND_TEXT[edge.kind]} edge</h2>
            {edge.status && edge.kind === 'dependency' && <Badge mono>${edge.status}</Badge>}
          </div>
          <div className="flex min-w-0 items-center gap-1.5">
            <Chip className="min-w-0 font-mono" onClick={() => edge.source !== START_KEY && select(edge.source)}>
              {label(edge.source)}
            </Chip>
            <ArrowRight className="size-3.5 shrink-0 text-fg-3" role="img" aria-label="to" />
            <Chip className="min-w-0 font-mono" onClick={() => select(edge.target)}>
              {label(edge.target)}
            </Chip>
          </div>
        </div>
        {disabled && <ReadOnlyNote reason={editor.file.readOnlyReason ?? 'This file is read only.'} />}
        {edge.kind === 'dependency' && edge.status && (
          <Section title="Waits until">
            {edge.editable && !edge.ignored ? (
              <div className="flex items-center gap-1.5">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-fg-2">{label(edge.source)}</span>
                <StatusSelect
                  label="Status"
                  value={edge.status}
                  onChange={status => apply(setEdgeStatus(editor.doc, target, status), `Edge to ${status}`)}
                />
              </div>
            ) : (
              <p className="font-mono text-xs text-fg-2">{edge.status}</p>
            )}
            <Muted>{STATUS_HELP[edge.status]}</Muted>
          </Section>
        )}
        {notes.length > 0 && (
          <Section title="About this edge">
            {notes.map(note => (
              <Note key={note.text} tone={note.tone}>
                {note.text}
              </Note>
            ))}
          </Section>
        )}
        {edge.kind === 'dependency' && edge.editable && (
          <Section title="Remove">
            <Muted>
              {label(edge.target)} stops waiting for {label(edge.source)}. When it is the last dependency the key is
              removed.
            </Muted>
            <Button
              variant="danger"
              size="sm"
              icon={<Trash2 />}
              disabled={disabled}
              className="self-start"
              onClick={() => {
                const result = apply(disconnect(editor.doc, target), 'Remove dependency');
                if (result.ok && editor.chain.id) useEditorSelection.getState().clear(editor.chain.id);
              }}
            >
              Delete edge
            </Button>
          </Section>
        )}
      </div>
    </FormEnvProvider>
  );
}
