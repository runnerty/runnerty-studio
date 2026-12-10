// Expression fields: the input of every text that may hold `@FUNC(...)` expressions.
export { ExpressionField } from './ExpressionField.tsx';
export type { ExpressionFieldHandle, ExpressionFieldProps } from './ExpressionField.tsx';
export {
  ENGINE_VALUES,
  ExprScopeProvider,
  buildScope,
  readableFrom,
  useEnvNames,
  useExprScope,
  useFunctionCatalog
} from './scope.tsx';
export type { ExprScope, Readable, ScopeItem } from './scope.tsx';
export { fieldProblems, sqlPlaceholders } from './editor.ts';
export type { FieldLanguage, FieldProblem } from './editor.ts';
export { ResolvePopover } from './ResolvePopover.tsx';
export { FunctionCatalog } from './FunctionCatalog.tsx';
