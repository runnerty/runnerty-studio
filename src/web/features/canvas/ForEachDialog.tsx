/**
 * "Run per row": wrap blocks in a new for_each container (`wrapInForEach`), or make one block run once per row
 * itself (`makeForEach`). The header is asked here; the model checks it as it is typed and its refusal is shown
 * before anything is written.
 */
import { useEffect, useMemo, useState } from 'react';
import { Repeat, TriangleAlert } from 'lucide-react';
import { allIds, indexChain, makeForEach, wrapInForEach, type OperationResult } from '../../../shared/model/index.ts';
import { modelField, useT } from '../../i18n/index.ts';
import { Button, Dialog, Field, Input, Select } from '../../ui/index.ts';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { runOperation } from './actions.ts';
import { uniqueId } from './executors.ts';

export interface ForEachRequest {
  mode: 'wrap' | 'make';
  /** Keys of the blocks (one for `make`). */
  keys: string[];
}

const ON_ERROR = [
  { value: '-', label: 'forEach.onErrorDefault' },
  { value: 'abort', label: 'forEach.onErrorAbort' },
  { value: 'continue', label: 'forEach.onErrorContinue' },
  { value: 'ignore', label: 'forEach.onErrorIgnore' }
] as const;

/** Processes of the main chain that can give the rows, the most likely first. */
function candidates(editor: ChainEditor, keys: string[]): { key: string; hint: string }[] {
  const graph = editor.graph;
  const out = graph.nodes
    .filter(n => n.kind === 'process' && !n.parent && !n.perRow && !keys.includes(n.key))
    .map(n => ({ key: n.key, hint: n.kind === 'process' ? (n.executor?.id ?? '') : '' }));
  const waited = graph.edges
    .filter(e => e.kind === 'dependency' && keys.includes(e.target) && !keys.includes(e.source) && !e.ignored)
    .map(e => e.source);
  return [...out.filter(c => waited.includes(c.key)), ...out.filter(c => !waited.includes(c.key))];
}

export function ForEachDialog({
  editor,
  request,
  onClose
}: {
  editor: ChainEditor;
  request: ForEachRequest | null;
  onClose: () => void;
}) {
  const t = useT('canvas');
  const common = useT('common');
  const keys = useMemo(() => request?.keys ?? [], [request]);
  const sources = useMemo(() => (request ? candidates(editor, keys) : []), [editor, keys, request]);
  const [id, setId] = useState('');
  const [from, setFrom] = useState('');
  const [itemKey, setItemKey] = useState('');
  const [maxParallel, setMaxParallel] = useState('');
  const [onError, setOnError] = useState('-');

  // A fresh form for each request.
  useEffect(() => {
    if (!request) return;
    const taken = allIds(indexChain(editor.chain.value ?? {}));
    setId(uniqueId(taken, 'PER_ROW'));
    setFrom(candidates(editor, request.keys)[0]?.key ?? '');
    setItemKey('');
    setMaxParallel('');
    setOnError('-');
    // (editor changes with every edit: only a new request resets the form)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const options = {
    from,
    ...(itemKey.trim() ? { item_key: itemKey.trim() } : {}),
    ...(maxParallel.trim() ? { max_parallel: Number(maxParallel) } : {}),
    ...(onError !== '-' ? { on_error: onError as 'abort' | 'continue' | 'ignore' } : {})
  };
  const result: OperationResult | null = !request
    ? null
    : request.mode === 'wrap'
      ? wrapInForEach(editor.doc, keys, { ...options, id: id.trim() })
      : makeForEach(editor.doc, keys[0], options);
  const names = keys.map(key => key.split('/').pop()).join(', ');
  const wrap = request?.mode === 'wrap';

  const confirm = () => {
    if (!result?.ok) return;
    const applied = runOperation(editor, result, { announce: true });
    if (applied.ok) onClose();
  };

  return (
    <Dialog
      open={Boolean(request)}
      onOpenChange={open => !open && onClose()}
      title={wrap ? t('forEach.wrapTitle', { count: keys.length, names }) : t('forEach.makeTitle', { names })}
      description={
        wrap ? t('forEach.wrapDescription', { count: keys.length, names }) : t('forEach.makeDescription', { names })
      }
      icon={<Repeat />}
      size="md"
      footer={
        <>
          <Button onClick={onClose}>{common('action.cancel')}</Button>
          <Button variant="primary" icon={<Repeat />} disabled={!result?.ok} onClick={confirm}>
            {wrap ? t('forEach.wrap') : t('forEach.make')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={event => {
          event.preventDefault();
          confirm();
        }}
      >
        {wrap && (
          <Field label={t('forEach.id')} hint={t('forEach.idHint')}>
            {f => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                mono
                value={id}
                onChange={event => setId(event.target.value)}
                autoFocus
              />
            )}
          </Field>
        )}
        <Field label={t('forEach.from')} hint={t('forEach.fromHint')}>
          {f => (
            <Select
              id={f.id}
              value={from || undefined}
              onValueChange={setFrom}
              placeholder={t('forEach.fromPlaceholder')}
              options={sources.map(c => ({ value: c.key, label: c.key, hint: c.hint }))}
              className="w-full"
            />
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('forEach.itemKey')} hint={t('forEach.itemKeyHint')}>
            {f => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                mono
                placeholder="id"
                value={itemKey}
                onChange={event => setItemKey(event.target.value)}
              />
            )}
          </Field>
          <Field label={t('forEach.maxParallel')} hint={t('forEach.maxParallelHint')}>
            {f => (
              <Input
                id={f.id}
                aria-describedby={f.describedBy}
                inputMode="numeric"
                placeholder="1"
                value={maxParallel}
                onChange={event => setMaxParallel(event.target.value)}
              />
            )}
          </Field>
        </div>
        <Field label={t('forEach.onError')} hint="on_error.">
          {f => (
            <Select
              id={f.id}
              value={onError}
              onValueChange={setOnError}
              options={ON_ERROR.map(option => ({ value: option.value, label: t(option.label) }))}
              className="w-full"
            />
          )}
        </Field>
        {result && !result.ok && (
          <p
            role="alert"
            className="flex items-start gap-2 rounded-control border border-line bg-tile px-3 py-2 text-xs leading-5 text-warning"
          >
            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
            <span>{modelField(result, 'message')}</span>
          </p>
        )}
        {result?.ok && <p className="text-2xs leading-4 text-fg-3">{modelField(result, 'summary')}</p>}
        <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
      </form>
    </Dialog>
  );
}
