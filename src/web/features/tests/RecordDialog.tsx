/**
 * "Record from the last run": what the case did, and what of it to copy into `expect` (the workflow of
 * `runnerty test --show`: read what the chain did, copy what is right). `expectFromOutcome` builds an `expect`
 * the same run satisfies; it replaces the case's own `expect` as one undo step, then the case runs again.
 */
import { useMemo, useState } from 'react';
import { ClipboardCheck, Info } from 'lucide-react';
import type { TestCaseOutcome, TestRowOutcome } from '../../../shared/api.ts';
import { isObject } from '../../../shared/jsonedit.ts';
import { expectFromOutcome, setExpectation, type ExpectDetail } from '../../../shared/model/index.ts';
import { Badge, Button, Checkbox, Dialog, SegmentedControl, StatusDot } from '../../ui/index.ts';
import type { CaseContext } from './context.ts';
import { JsonView } from './JsonView.tsx';
import { short } from './model.ts';

/** The processes of an outcome in order: main ones, then those of the rows (once each). */
function processesOf(outcome: TestCaseOutcome): { id: string; status: string; inRows?: string }[] {
  const out: { id: string; status: string; inRows?: string }[] = [];
  const seen = new Set<string>();
  if (isObject(outcome.processes))
    for (const [id, p] of Object.entries(outcome.processes)) {
      seen.add(id);
      out.push({ id, status: p.status });
    }
  const addRows = (rows: TestRowOutcome[], forEach: string) => {
    for (const row of rows)
      for (const [id, p] of Object.entries(row.processes ?? {})) {
        if (seen.has(id)) continue;
        seen.add(id);
        out.push({ id, status: p.status, inRows: forEach });
      }
  };
  if (Array.isArray(outcome.rows)) addRows(outcome.rows, String(outcome.chain).split('/')[1] ?? 'rows');
  else if (isObject(outcome.rows))
    for (const [forEach, rows] of Object.entries(outcome.rows as Record<string, TestRowOutcome[]>))
      if (Array.isArray(rows)) addRows(rows, forEach);
  return out;
}

const LEVELS: { value: ExpectDetail; label: string }[] = [
  { value: 'status', label: 'Status only' },
  { value: 'received', label: '+ received' },
  { value: 'outputs', label: '+ outputs' },
  { value: 'notifications', label: '+ notifications' }
];

export function RecordDialog({
  context,
  outcome,
  root,
  onClose,
  onApplied
}: {
  context: CaseContext;
  outcome: TestCaseOutcome;
  /** The project's folder: values with it are paths of this machine. */
  root: string | undefined;
  onClose: () => void;
  /** After the expect is written (the page runs the case again). */
  onApplied: () => void;
}) {
  const processes = useMemo(() => processesOf(outcome), [outcome]);
  const [level, setLevel] = useState<ExpectDetail>('received');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(processes.map(p => p.id)));
  const [notified, setNotified] = useState<Set<number>>(() => new Set(outcome.notifications.map((_, i) => i)));
  const expect = useMemo(
    () =>
      expectFromOutcome(outcome, {
        include: level,
        processes: [...picked],
        notifications: [...notified].sort((a, b) => a - b),
        omitContaining: root ? [root] : []
      }),
    [outcome, level, picked, notified, root]
  );
  const omitted = useMemo(() => {
    if (!root) return false;
    const all = expectFromOutcome(outcome, {
      include: level,
      processes: [...picked],
      notifications: [...notified]
    });
    return JSON.stringify(all) !== JSON.stringify(expect);
  }, [outcome, level, picked, notified, expect, root]);
  const shared = context.info.sources.expect === 'shared';
  const toggle = <T,>(set: Set<T>, value: T, on: boolean): Set<T> => {
    const next = new Set(set);
    if (on) next.add(value);
    else next.delete(value);
    return next;
  };
  const apply = () => {
    const result = context.run(doc => setExpectation(doc, context.info.index, [], expect), {
      label: `Record expect of ${context.info.name} from the last run`
    });
    if (!result.ok) return;
    onClose();
    onApplied();
  };
  return (
    <Dialog
      open
      onOpenChange={next => !next && onClose()}
      size="lg"
      icon={<ClipboardCheck />}
      title="Record from the last run"
      description={`What ${context.info.name} did, copied into its expect: the same run passes it. Choose how much it asserts.`}
      footer={
        <>
          <span className="mr-auto text-2xs text-fg-3">
            {shared
              ? 'The expect of this case comes from the shared part: the case gets its own.'
              : 'Replaces the expect of this case.'}
          </span>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!context.writable} onClick={apply}>
            Write expect and run
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center gap-2 text-xs text-fg-2">
          <span>The chain ended with</span>
          <Badge
            tone={outcome.status === 'end' ? 'success' : 'error'}
            icon={<StatusDot status={outcome.status === 'end' ? 'end' : 'error'} size="xs" label={null} />}
          >
            {outcome.status}
          </Badge>
          <span className="text-fg-3">
            · {processes.length} process{processes.length === 1 ? '' : 'es'} · {outcome.notifications.length}{' '}
            notification
            {outcome.notifications.length === 1 ? '' : 's'}
          </span>
        </div>
        <SegmentedControl<ExpectDetail>
          label="What to assert"
          value={level}
          onValueChange={setLevel}
          options={LEVELS}
          className="self-start"
        />
        <p className="-mt-2 text-2xs text-fg-3">
          Status: chain, processes (with ignored_by) and rows · received: + attempts and the params of the last
          execution · outputs: + outputs, msg_output, err_output · notifications: + the notifications sent.
        </p>
        <div className="grid grid-cols-2 gap-4">
          <fieldset className="flex min-w-0 flex-col gap-1.5">
            <legend className="mb-1.5 text-xs font-medium text-fg-2">Processes</legend>
            {processes.map(p => (
              <label key={p.id} className="flex min-w-0 items-center gap-2 text-xs">
                <Checkbox
                  checked={picked.has(p.id)}
                  onCheckedChange={on => setPicked(set => toggle(set, p.id, on === true))}
                  aria-label={`Assert ${p.id}`}
                />
                <span className="min-w-0 truncate font-mono text-[11.5px] text-fg">
                  {p.inRows && <span className="text-fg-3">{p.inRows} › </span>}
                  {p.id}
                </span>
                <span className="ml-auto text-2xs text-fg-3">{p.status}</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="flex min-w-0 flex-col gap-1.5" disabled={level !== 'notifications'}>
            <legend className="mb-1.5 text-xs font-medium text-fg-2">Notifications sent</legend>
            {outcome.notifications.length === 0 && <p className="text-2xs text-fg-3">None.</p>}
            {outcome.notifications.map((n, index) => (
              <label key={index} className="flex min-w-0 items-center gap-2 text-xs">
                <Checkbox
                  checked={notified.has(index)}
                  disabled={level !== 'notifications'}
                  onCheckedChange={on => setNotified(set => toggle(set, index, on === true))}
                  aria-label={`Assert notification ${index + 1}`}
                />
                <span className="min-w-0 truncate font-mono text-[11px] text-fg-2" title={JSON.stringify(n)}>
                  {n.event} {n.process ?? n.chain} {typeof n.message === 'string' ? short(n.message, 48) : ''}
                </span>
              </label>
            ))}
          </fieldset>
        </div>
        {(omitted || root) && (
          <p className="flex items-start gap-2 rounded-control bg-tile px-2.5 py-2 text-2xs text-fg-3">
            <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
            <span>
              Values that contain <span className="font-mono text-fg-2">{root}</span> are left out: they are paths of
              this machine (a @FILE in received), and a test that asserts them passes only here.
              {omitted ? ' Some were left out of this expect.' : ''}
            </span>
          </p>
        )}
        <div>
          <h4 className="mb-1.5 text-xs font-medium text-fg-2">The expect to write</h4>
          <JsonView value={expect} open={3} className="max-h-[260px] overflow-y-auto" />
        </div>
      </div>
    </Dialog>
  );
}
