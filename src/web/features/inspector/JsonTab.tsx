import { useEffect, useRef, useState } from 'react';
import { deepEqual, existingPrefix, locationOf, parseDocument, type JsonPath } from '../../../shared/jsonedit.ts';
import { setField } from '../../../shared/model/index.ts';
import { useDocuments } from '../../store/documents.ts';
import { CodeEditor, type CodeEditorHandle } from '../../ui/index.ts';
import { useFormEnv } from '../forms/index.ts';
import { useElement } from './model.ts';

/**
 * The element as JSON, editable and synced both ways: valid JSON is written with `setField` (minimal edits:
 * unknown keys and the formatting of the file stay); invalid JSON shows the error and writes nothing.
 */
export function JsonTab({ focus }: { focus?: { path: JsonPath; tick: number } | null }) {
  const { editor, base, value } = useElement();
  const { disabled } = useFormEnv();
  const canonical = JSON.stringify(value, null, 2);
  const [text, setText] = useState(canonical);
  const [error, setError] = useState<string | null>(null);
  const textRef = useRef(text);
  textRef.current = text;
  const handle = useRef<CodeEditorHandle>(null);

  useEffect(() => {
    let same = false;
    try {
      same = deepEqual(JSON.parse(textRef.current), value);
    } catch {
      same = false;
    }
    if (!same) {
      setText(canonical);
      setError(null);
    }
  }, [canonical, value]);

  useEffect(() => {
    if (!focus || focus.path.length === 0) return;
    const tree = parseDocument(textRef.current).tree;
    const location = locationOf(textRef.current, existingPrefix(tree, focus.path), tree);
    if (location) setTimeout(() => handle.current?.select(location.offset, location.offset + location.length), 30);
  }, [focus]);

  const store = () => useDocuments.getState();
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 border-b border-line px-3.5 py-2 text-2xs text-fg-3">
        <span className="min-w-0 flex-1 truncate">
          {error ? (
            <span className="text-error">Not valid JSON, nothing written: {error}</span>
          ) : (
            'Edits here are written to the file as you type.'
          )}
        </span>
      </div>
      <div className="min-h-[320px] flex-1">
        <CodeEditor
          handle={handle}
          value={text}
          label="JSON of the selected element"
          readOnly={disabled}
          onUndo={() => store().undo()}
          onRedo={() => store().redo()}
          onChange={next => {
            setText(next);
            let parsed: unknown;
            try {
              parsed = JSON.parse(next);
            } catch (failure) {
              setError((failure as Error).message);
              return;
            }
            const result = setField(editor.doc, base, parsed);
            if (!result.ok) {
              setError(result.message);
              return;
            }
            setError(null);
            editor.apply(result, {
              label: 'Edit JSON',
              coalesceKey: `json:${editor.file.id}:${JSON.stringify(base)}`,
              silent: true
            });
          }}
        />
      </div>
    </div>
  );
}
