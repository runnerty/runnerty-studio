import { afterEach, describe, expect, it } from 'vitest';
import type { ServerText } from '../../src/shared/api.ts';
import { shapeOfChain } from '../../src/server/runs/chain-shape.ts';
import { RunReason } from '../../src/server/runs/reasons.ts';
import { degrade, observe } from '../../src/server/runs/snapshot.ts';
import { part, type Said } from '../../src/server/text.ts';
import enRun from '../../src/web/i18n/messages/en/run.ts';
import { serverReason, serverText, setActiveLanguage } from '../../src/web/i18n/index.ts';

/**
 * The reasons the Studio writes in a run carry a code and parameters beside their English, which is unchanged: the
 * mapping of the engine's answer, the combined reasons, the English catalog of the web (the source of the
 * translations) and the Spanish rendering.
 */

afterEach(() => setActiveLanguage('en'));

/** A `ServerText` rendered with an English catalog, nested parts included. */
function fromCatalog(catalog: Record<string, unknown>, kind: string, text: ServerText): string {
  const message = catalog[`${kind}.${text.code}`];
  if (typeof message !== 'string') throw new Error(`No message ${kind}.${text.code}`);
  return message.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const value = text.params?.[name];
    if (value === undefined) return whole;
    return typeof value === 'object' ? fromCatalog(catalog, kind, value) : String(value);
  });
}

const how = RunReason.exitSignal('SIGTERM');
const ALL: Said[] = [
  RunReason.stopped(),
  RunReason.stoppedAnd(RunReason.exitedBeforeApi(RunReason.exitCode(1))),
  RunReason.engineNotStarted('spawn ENOENT'),
  RunReason.notQueued('ORDERS'),
  RunReason.apiTimeout(60),
  RunReason.logsOnly(RunReason.apiTimeout(60)),
  RunReason.apiLost('connect ECONNREFUSED'),
  RunReason.iterationsEnded(),
  RunReason.iterationsExited(RunReason.exitCode(2)),
  RunReason.exitedBeforeApi(how),
  RunReason.killedBeforeFinal(how),
  RunReason.exitedBeforeFinal(RunReason.exitCode(null)),
  RunReason.orphan(),
  RunReason.chainNotStarted(),
  RunReason.notObserved(),
  RunReason.iterationsHidden(),
  RunReason.processNotReported(),
  RunReason.endedWithoutStart(),
  RunReason.rowsFailed(),
  RunReason.didNotRun(),
  RunReason.engineStatus('"weird"'),
  RunReason.fromNotReported('LIST'),
  RunReason.rowsAborted('LIST'),
  RunReason.rowsStatus('"odd"'),
  RunReason.rowsUnmatched(2, 'LIST'),
  RunReason.fromLeftOut('LIST', 'until'),
  RunReason.fromIgnored('LIST'),
  RunReason.fromIgnoredBecause('LIST', 'when'),
  RunReason.fromFailed('LIST'),
  RunReason.fromDidNotRun('LIST'),
  RunReason.fromStopped('LIST'),
  RunReason.dependentParentFailed('MAIN'),
  RunReason.dependentApiLost('socket hang up'),
  RunReason.dependentBlocked(),
  RunReason.dependentLate(10),
  RunReason.dependentEndUnseen(),
  RunReason.dependentStartUnseen()
];

describe('the reasons of a run', () => {
  it('keep their English, byte for byte, beside a code', () => {
    expect(RunReason.stoppedAnd(RunReason.exitedBeforeApi(how))).toEqual({
      text: 'Stopped from the Studio. The engine exited (signal SIGTERM) before its API answered: the run was not observed. See the log.',
      code: 'stopped-and',
      params: {
        reason: { code: 'exited-before-api', params: { how: { code: 'exit-signal', params: { signal: 'SIGTERM' } } } }
      }
    });
    expect(RunReason.logsOnly(RunReason.apiTimeout(60)).text).toBe(
      'The API of the engine did not answer within 60 s. Only the log is known; stop the run when it is over.'
    );
    expect(RunReason.exitedBeforeFinal(RunReason.exitCode(null)).text).toBe(
      'The engine exited (code null) before the Studio read the final state.'
    );
    expect(part(RunReason.notQueued('X'))).toEqual({ code: 'not-queued', params: { chain: 'X' } });
  });

  it('are the English messages of the web catalog (`reason.<code>` of run)', () => {
    const codes = new Set<string>();
    for (const said of ALL) {
      expect(fromCatalog(enRun, 'reason', said)).toBe(said.text);
      codes.add(said.code);
    }
    // Every factory is covered (the parts of how the engine exited are inside others).
    expect(codes.size + 2).toBe(Object.keys(RunReason).length);
  });

  it('the mapping of the engine’s answer gives them to processes and for_each groups', () => {
    const shape = shapeOfChain({
      id: 'C',
      processes: [{ id: 'A' }, { id: 'B' }, { id: 'LIST' }, { id: 'EACH', for_each: { from: 'LIST' }, exec: {} }]
    });
    const result = observe(
      shape,
      {
        id: 'C',
        status: 'end',
        started_at: 't',
        ended_at: 'u',
        processes: [
          { id: 'B', status: 'weird' },
          { id: 'LIST', status: 'ignored', ignore_reason: 'when' }
        ]
      },
      { stopRequested: false }
    );
    expect(result.processes[0]).toEqual({
      id: 'A',
      status: 'unknown',
      reason: 'The engine did not report this process.',
      reasonCode: 'process-not-reported'
    });
    expect(result.processes[1]).toMatchObject({
      reason: 'The engine reported the status "weird".',
      reasonCode: 'engine-status',
      reasonParams: { status: '"weird"' }
    });
    // The engine's own words have no code.
    expect(result.processes[2]).toEqual({ id: 'LIST', status: 'ignored', reason: 'when' });
    expect(result.forEach[0]).toMatchObject({
      status: 'ignored',
      reason: 'LIST was ignored (when): no rows ran.',
      reasonCode: 'from-ignored-because',
      reasonParams: { process: 'LIST', why: 'when' }
    });

    const until = observe(
      shape,
      { id: 'C', status: 'end', ended_at: 'u', processes: [{ id: 'LIST', status: 'end' }] },
      { until: 'A', stopRequested: false }
    );
    expect(until.processes[2]).toEqual({ id: 'LIST', status: 'skipped', reason: 'until' });
    expect(until.forEach[0]).toMatchObject({
      reason: 'LIST was left out by until: no rows ran.',
      reasonCode: 'from-left-out',
      reasonParams: { process: 'LIST', by: 'until' }
    });
  });

  it('degrade gives its reason with the code, and a plain reason drops an earlier code', () => {
    const state = {
      processes: [{ id: 'A', status: 'waiting' as const, ...{ reason: 'It did not run.', reasonCode: 'did-not-run' } }],
      forEach: [
        {
          id: 'E',
          from: 'A',
          status: 'running' as const,
          failed: 0,
          rows: [{ index: 0, status: 'running' as const, processes: [] }]
        }
      ]
    };
    const lost = degrade(state, RunReason.apiLost('EPIPE'));
    expect(lost.processes[0]).toEqual({
      id: 'A',
      status: 'unknown',
      reason: 'The API of the engine stopped answering (EPIPE): the states are not known.',
      reasonCode: 'api-lost',
      reasonParams: { detail: 'EPIPE' }
    });
    expect(lost.forEach[0]).toMatchObject({ status: 'unknown', reasonCode: 'api-lost' });
    expect(lost.forEach[0].rows[0]).toMatchObject({ status: 'unknown', reasonCode: 'api-lost' });
    expect(degrade(state, 'lost').processes[0]).toEqual({ id: 'A', status: 'unknown', reason: 'lost' });
  });
});

describe('the web shows them in the language of the moment', () => {
  const combined = RunReason.stoppedAnd(RunReason.exitedBeforeApi(how));
  const item = { reason: combined.text, reasonCode: combined.code, reasonParams: combined.params };

  it('English: the server’s text as it came', () => {
    expect(serverReason('run', item)).toBe(combined.text);
  });

  it('Spanish: the catalog, parts included; the English text without a code or with an unknown one', () => {
    setActiveLanguage('es');
    expect(serverReason('run', item)).toBe(
      'Detenida desde el Studio. El motor terminó (señal SIGTERM) antes de que respondiera su API: la ejecución no se observó. Consulta el log.'
    );
    const timeout = RunReason.logsOnly(RunReason.apiTimeout(60));
    expect(serverText('run', 'reason', part(timeout), timeout.text)).toBe(
      'La API del motor no respondió en 60 s. Solo se conoce el log; detén la ejecución cuando termine.'
    );
    expect(serverReason('run', { reason: 'until' })).toBe('until');
    expect(serverReason('run', { reason: 'Something new.', reasonCode: 'not-a-code' })).toBe('Something new.');
    // A part the catalog does not know: the whole English text.
    expect(serverText('run', 'reason', { code: 'stopped-and', params: { reason: { code: 'nope' } } }, 'English.')).toBe(
      'English.'
    );
    expect(serverReason('run', undefined)).toBeUndefined();
  });
});
