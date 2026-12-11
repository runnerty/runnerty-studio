import type { ServerParams, ServerText } from '../shared/api.ts';

/**
 * A sentence of the Studio server: its English text, as it always was, and its translatable form (a code and its
 * parameters, `ServerText` of src/shared/api.ts). The English is written where the code is, so both stay together:
 *
 *   const why = said(`The engine did not start the chain ${id}: see the log.`, 'not-queued', { chain: id });
 *   setReason(snapshot, why);   // reason, reasonCode, reasonParams
 */
export interface Said extends ServerText {
  text: string;
}

export function said(text: string, code: string, params?: ServerParams): Said {
  return params ? { text, code, params } : { text, code };
}

/** The translatable form alone: a parameter of another text. */
export function part(value: Said): ServerText {
  return value.params ? { code: value.code, params: value.params } : { code: value.code };
}

interface ReasonFields {
  reason?: string;
  reasonCode?: string;
  reasonParams?: ServerParams;
}

interface ErrorFields {
  error?: string;
  errorCode?: string;
  errorParams?: ServerParams;
}

/**
 * Sets `reason` (with its code and parameters) on a state, or removes all three. A plain string is a reason
 * without a code (a keyword as `until`, or the engine's own words).
 */
export function setReason<T extends ReasonFields>(target: T, reason: Said | string | undefined): T {
  delete target.reason;
  delete target.reasonCode;
  delete target.reasonParams;
  if (reason === undefined) return target;
  if (typeof reason === 'string') {
    target.reason = reason;
    return target;
  }
  target.reason = reason.text;
  target.reasonCode = reason.code;
  if (reason.params) target.reasonParams = reason.params;
  return target;
}

/** A copy of a state with another reason (see `setReason`). */
export function withReason<T extends ReasonFields>(target: T, reason: Said | string | undefined): T {
  return setReason({ ...target }, reason);
}

/** `reason` with its code and parameters, to spread into a new object. */
export function reasonFields(reason: Said): { reason: string; reasonCode: string; reasonParams?: ServerParams } {
  return setReason({}, reason) as { reason: string; reasonCode: string; reasonParams?: ServerParams };
}

/** `error` with its code and parameters, to spread into an answer. */
export function errorFields(error: Said): Required<Pick<ErrorFields, 'error' | 'errorCode'>> & ErrorFields {
  return error.params
    ? { error: error.text, errorCode: error.code, errorParams: error.params }
    : { error: error.text, errorCode: error.code };
}
