import { part, said, type Said } from '../text.ts';

/**
 * The reasons the Studio writes in a run (of the run, its processes, rows, for_each groups and dependent chains):
 * the English as it always was, with a stable code. The web translates them (`reason.<code>` of its `run`
 * namespace). Keywords the engine or the request give (`until`, `force_process`, `expect`, the engine's
 * `ignore_reason`) are not here: they are shown as they are.
 */
export const RunReason = {
  // ───────── the run
  stopped: (): Said => said('Stopped from the Studio.', 'stopped'),
  /** "Stopped from the Studio." followed by what else is known. */
  stoppedAnd: (reason: Said): Said =>
    said(`Stopped from the Studio. ${reason.text}`, 'stopped-and', { reason: part(reason) }),
  engineNotStarted: (detail: string): Said =>
    said(`The engine could not be started: ${detail}`, 'engine-not-started', { detail }),
  notQueued: (chain: string): Said =>
    said(`The engine did not start the chain ${chain}: see the log.`, 'not-queued', { chain }),
  apiTimeout: (seconds: number): Said =>
    said(`The API of the engine did not answer within ${seconds} s.`, 'api-timeout', { seconds }),
  /** A reason, and that only the log is known from then on. */
  logsOnly: (reason: Said): Said =>
    said(`${reason.text} Only the log is known; stop the run when it is over.`, 'logs-only', {
      reason: part(reason)
    }),
  apiLost: (detail: string): Said =>
    said(`The API of the engine stopped answering (${detail}): the states are not known.`, 'api-lost', { detail }),
  iterationsEnded: (): Said =>
    said('Reported by the exit code of the engine (--end): every iteration ended well.', 'iterations-ended'),
  iterationsExited: (how: Said): Said =>
    said(`The engine exited (${how.text}): an iteration failed, or the engine did. See the log.`, 'iterations-exited', {
      how: part(how)
    }),
  exitedBeforeApi: (how: Said): Said =>
    said(
      `The engine exited (${how.text}) before its API answered: the run was not observed. See the log.`,
      'exited-before-api',
      { how: part(how) }
    ),
  killedBeforeFinal: (how: Said): Said =>
    said(
      `The engine was killed from the Studio (${how.text}) before the final states were read.`,
      'killed-before-final',
      { how: part(how) }
    ),
  exitedBeforeFinal: (how: Said): Said =>
    said(`The engine exited (${how.text}) before the Studio read the final state.`, 'exited-before-final', {
      how: part(how)
    }),
  orphan: (): Said =>
    said(
      'The Studio that started this run stopped (it crashed or was killed) before the run was over: a later Studio ended its engine. The result is not known.',
      'orphan'
    ),

  // ───────── how the engine exited (a part of the reasons above)
  exitCode: (code: number | null): Said => said(`code ${code}`, 'exit-code', { code: String(code) }),
  exitSignal: (signal: string): Said => said(`signal ${signal}`, 'exit-signal', { signal }),

  // ───────── a process
  chainNotStarted: (): Said => said('The chain was not started.', 'chain-not-started'),
  notObserved: (): Said => said('Not observed: the API of the engine never answered.', 'not-observed'),
  iterationsHidden: (): Said =>
    said(
      'The iterations of an iterable chain are not visible through the API of the engine: only the log shows them.',
      'iterations-hidden'
    ),
  processNotReported: (): Said => said('The engine did not report this process.', 'process-not-reported'),
  endedWithoutStart: (): Said => said('The engine reported it ended, but without a start time.', 'ended-without-start'),
  rowsFailed: (): Said => said('Its rows failed.', 'rows-failed'),
  didNotRun: (): Said => said('It did not run.', 'did-not-run'),
  /** A status the Studio does not know (`status`: the engine's value as JSON). */
  engineStatus: (status: string): Said =>
    said(`The engine reported the status ${status}.`, 'engine-status', { status }),

  // ───────── a for_each group
  fromNotReported: (process: string): Said =>
    said(`The engine did not report the process ${process}.`, 'from-not-reported', { process }),
  rowsAborted: (process: string): Said =>
    said(`Rows over ${process} were aborted, and the engine does not say of which for_each.`, 'rows-aborted', {
      process
    }),
  rowsStatus: (status: string): Said => said(`The engine reported the rows as ${status}.`, 'rows-status', { status }),
  rowsUnmatched: (count: number, process: string): Said =>
    said(`${count} row(s) of ${process} could not be matched to a for_each.`, 'rows-unmatched', { count, process }),
  /** `by`: the keyword that left it out (`until`, `force_process`). */
  fromLeftOut: (process: string, by: string): Said =>
    said(`${process} was left out by ${by}: no rows ran.`, 'from-left-out', { process, by }),
  fromIgnored: (process: string): Said => said(`${process} was ignored: no rows ran.`, 'from-ignored', { process }),
  /** `why`: the engine's `ignore_reason`. */
  fromIgnoredBecause: (process: string, why: string): Said =>
    said(`${process} was ignored (${why}): no rows ran.`, 'from-ignored-because', { process, why }),
  fromFailed: (process: string): Said => said(`${process} did not end well: no rows ran.`, 'from-failed', { process }),
  fromDidNotRun: (process: string): Said =>
    said(`${process} did not run: no rows ran.`, 'from-did-not-run', { process }),
  fromStopped: (process: string): Said => said(`${process} was stopped: no rows ran.`, 'from-stopped', { process }),

  // ───────── a dependent chain
  dependentParentFailed: (chain: string): Said =>
    said(
      `Not started: ${chain} did not end well (the engine starts it only when it does).`,
      'dependent-parent-failed',
      { chain }
    ),
  dependentApiLost: (detail: string): Said =>
    said(`The API of the engine stopped answering (${detail}): its state is not known.`, 'dependent-api-lost', {
      detail
    }),
  dependentBlocked: (): Said =>
    said('Not started: a chain it depends on did not end well (or its end is not known).', 'dependent-blocked'),
  dependentLate: (seconds: number): Said =>
    said(`The engine did not start it within ${seconds} s of the end of what it waits for.`, 'dependent-late', {
      seconds
    }),
  dependentEndUnseen: (): Said => said('The run ended before the engine reported its end.', 'dependent-end-unseen'),
  dependentStartUnseen: (): Said => said('The run ended before the engine started it.', 'dependent-start-unseen')
};
