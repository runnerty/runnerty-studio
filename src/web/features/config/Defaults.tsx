import { isObject, valueAt } from '../../../shared/jsonedit.ts';
import { SegmentedControl } from '../../ui/index.ts';
import { FieldFrame, PlainInput, useFormEnv } from '../forms/index.ts';
import { useConfig } from './model.tsx';
import { CHAIN_EVENTS, NotificationsBlock, PROCESS_EVENTS } from './Notifications.tsx';
import {
  ChoiceField,
  FieldGrid,
  JsonField,
  NumberField,
  OtherKeys,
  SectionHeader,
  SettingsCard,
  SwitchField,
  TimeField
} from './parts.tsx';

const PROCESS_KEYS = [
  'notifications',
  'retries',
  'retry_delay',
  'notificate_only_last_fail',
  'timeout',
  'chain_action_on_fail',
  'ignore_in_final_chain_status',
  'output'
];

const ACTION_HELP: Record<string, string> = {
  abort: 'abort: the chain stops and fails (the default).',
  continue: 'continue: the chain goes on; what depends on it waits for its end and is left out.',
  retry: 'retry: the chain starts again (with its retries).'
};

/** `defaults`: notifications of every chain, and what every process gets unless it says otherwise. */
export function DefaultsSection() {
  const { config } = useConfig();
  const action = valueAt(config, ['defaults', 'process', 'chain_action_on_fail']);
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Defaults"
        description="What every chain and process gets unless it gives its own: process > chain defaults_processes > these. An explicit 0 or false in a process wins."
      />
      <SettingsCard
        title="Every chain"
        description="defaults.chain: notifications of chain events, merged event by event with each chain's own."
        path="defaults.chain"
      >
        <NotificationsBlock path={['defaults', 'chain', 'notifications']} events={CHAIN_EVENTS} title="Notifications" />
        <OtherKeys path={['defaults', 'chain']} known={['notifications']} />
      </SettingsCard>
      <SettingsCard
        title="Every process"
        description="defaults.process: retries, timeout, what a failure does, notifications and log files."
        path="defaults.process"
      >
        <FieldGrid columns={3}>
          <NumberField path={['defaults', 'process', 'retries']} label="Retries" integer placeholder="0" />
          <TimeField
            path={['defaults', 'process', 'retry_delay']}
            label="Retry delay"
            placeholder="none"
            help="Between attempts: 30s, 5m or milliseconds."
          />
          <TimeoutField />
        </FieldGrid>
        <FieldGrid>
          <ChoiceField
            path={['defaults', 'process', 'chain_action_on_fail']}
            label="Chain action on fail"
            options={[{ value: 'abort' }, { value: 'continue' }, { value: 'retry' }]}
            help={
              typeof action === 'string' ? (ACTION_HELP[action] ?? `"${action}" is a legacy value.`) : ACTION_HELP.abort
            }
          />
          <div className="flex flex-col gap-2">
            <SwitchField
              path={['defaults', 'process', 'notificate_only_last_fail']}
              label="Notify only the last fail"
              help="on_fail only for the last attempt, not for each retry."
            />
            <SwitchField
              path={['defaults', 'process', 'ignore_in_final_chain_status']}
              label="Leave failures out of the chain result"
              help="Default: yes with continue, else no."
            />
          </div>
        </FieldGrid>
        <NotificationsBlock
          path={['defaults', 'process', 'notifications']}
          events={PROCESS_EVENTS}
          title="Notifications"
        />
        <JsonField
          path={['defaults', 'process', 'output']}
          label="Log files (output)"
          template={[
            {
              file_name: './logs/@GV(CHAIN_ID).log',
              write: ['@GV(PROCESS_ID): @GV(PROCESS_EXEC_ERR_OUTPUT)\n'],
              concat: true,
              maxsize: '10mb'
            }
          ]}
          help='A list of { "file_name", "write": [...], "concat", "maxsize" }: what each process appends to a file.'
        />
        <OtherKeys path={['defaults', 'process']} known={PROCESS_KEYS} />
      </SettingsCard>
      <OtherKeys path={['defaults']} known={['chain', 'process']} label="Other defaults (JSON)" />
    </div>
  );
}

/** `timeout: { delay, action }`: a delay, and end or error when it is reached. */
function TimeoutField() {
  const { config, set } = useConfig();
  const { disabled } = useFormEnv();
  const path = ['defaults', 'process', 'timeout'];
  const value = valueAt(config, path);
  if (value !== undefined && !isObject(value))
    return <JsonField path={path} label="Timeout" help='{ "delay": "1h", "action": "error" }' />;
  const delay = isObject(value) ? value.delay : undefined;
  const action = isObject(value) && typeof value.action === 'string' ? value.action : undefined;
  return (
    <FieldFrame
      label="Timeout"
      path={path}
      deep
      help="After this time a process is stopped: end (ends well) or error (fails, retried if it has retries)."
    >
      {ids => (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
          <PlainInput
            id={ids.id}
            label="Timeout delay"
            describedBy={ids.describedBy}
            value={delay === undefined ? undefined : String(delay)}
            placeholder="none"
            onChange={next => {
              if (next === undefined) set(path, undefined);
              else set([...path, 'delay'], /^\d+$/.test(next) ? Number(next) : next);
            }}
          />
          <SegmentedControl
            label="Timeout action"
            size="sm"
            value={action ?? (isObject(value) ? 'end' : '')}
            options={['end', 'error'].map(option => ({ value: option, label: option, disabled }))}
            onValueChange={next =>
              set(isObject(value) ? [...path, 'action'] : path, isObject(value) ? next : { delay: '1h', action: next })
            }
          />
        </div>
      )}
    </FieldFrame>
  );
}
