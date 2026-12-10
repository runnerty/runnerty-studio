import { useMemo } from 'react';
import type { GraphNode } from '../../../shared/model/index.ts';
import type { FieldDiagnostic, FormEnv } from '../forms/index.ts';
import { QuickFixButtons } from '../problems/quickfix.tsx';
import type { ChainEditor } from '../chain-editor/useChainEditor.ts';
import { OutsideValueNudge } from './nudge.tsx';

/**
 * The form environment of an element of the inspector: read-only state, its diagnostics with their quick fixes,
 * and (for a process) the security nudge of its command or query.
 */
export function useInspectorFormEnv(
  editor: ChainEditor,
  node: GraphNode,
  diagnostics: FieldDiagnostic[],
  scope?: string
): FormEnv {
  const disabled = !editor.writable;
  return useMemo<FormEnv>(
    () => ({
      disabled,
      diagnostics,
      ...(scope ? { scope } : {}),
      renderFixes: diagnostic =>
        diagnostic.source ? <QuickFixButtons diagnostic={diagnostic.source} disabled={disabled} /> : null,
      ...(node.kind === 'process'
        ? {
            renderNudge: (path, text, language) =>
              disabled ? null : (
                <OutsideValueNudge editor={editor} node={node} path={path} text={text} language={language} />
              )
          }
        : {})
    }),
    [disabled, diagnostics, scope, editor, node]
  );
}
