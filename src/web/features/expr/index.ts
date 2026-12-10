// Expression fields: the input of every text that may hold `@FUNC(...)` expressions.
export { ExpressionField } from './ExpressionField.tsx';
export type { ExpressionFieldHandle, ExpressionFieldProps } from './ExpressionField.tsx';
export { ExprScopeProvider, buildScope, useEnvNames, useExprScope, useFunctionCatalog } from './scope.tsx';
export type { ExprScope, ScopeItem } from './scope.tsx';
export { sqlPlaceholders } from './editor.ts';
export type { FieldLanguage } from './editor.ts';
export { ResolvePopover } from './ResolvePopover.tsx';
export { FunctionCatalog } from './FunctionCatalog.tsx';
