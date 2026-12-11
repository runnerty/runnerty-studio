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
import { useT } from '../../i18n/index.ts';
import type { MessageKey } from '../../i18n/index.ts';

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

const ACTION_HELP = {
  abort: 'defaults.action.abort',
  continue: 'defaults.action.continue',
  retry: 'defaults.action.retry'
} as const satisfies Record<string, MessageKey<'config'>>;

/** `defaults`: notifications of every chain, and what every process gets unless it says otherwise. */
export function DefaultsSection() {
  const t = useT('config');
  const { config } = useConfig();
  const action = valueAt(config, ['defaults', 'process', 'chain_action_on_fail']);
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('section.defaults')} description={t('defaults.description')} />
      <SettingsCard
        title={t('defaults.chain.title')}
        description={t('defaults.chain.description')}
        path="defaults.chain"
      >
        <NotificationsBlock
          path={['defaults', 'chain', 'notifications']}
          events={CHAIN_EVENTS}
          title={t('notif.title')}
        />
        <OtherKeys path={['defaults', 'chain']} known={['notifications']} />
      </SettingsCard>
      <SettingsCard
        title={t('defaults.process.title')}
        description={t('defaults.process.description')}
        path="defaults.process"
      >
        <FieldGrid columns={3}>
          <NumberField
            path={['defaults', 'process', 'retries']}
            label={t('defaults.retries')}
            integer
            placeholder="0"
          />
          <TimeField
            path={['defaults', 'process', 'retry_delay']}
            label={t('defaults.retryDelay')}
            placeholder={t('defaults.none')}
            help={t('defaults.retryDelay.help')}
          />
          <TimeoutField />
        </FieldGrid>
        <FieldGrid>
          <ChoiceField
            path={['defaults', 'process', 'chain_action_on_fail']}
            label={t('defaults.actionOnFail')}
            options={[{ value: 'abort' }, { value: 'continue' }, { value: 'retry' }]}
            help={
              typeof action === 'string'
                ? Object.hasOwn(ACTION_HELP, action)
                  ? t(ACTION_HELP[action as keyof typeof ACTION_HELP])
                  : t('defaults.action.legacy', { action })
                : t(ACTION_HELP.abort)
            }
          />
          <div className="flex flex-col gap-2">
            <SwitchField
              path={['defaults', 'process', 'notificate_only_last_fail']}
              label={t('defaults.onlyLastFail')}
              help={t('defaults.onlyLastFail.help')}
            />
            <SwitchField
              path={['defaults', 'process', 'ignore_in_final_chain_status']}
              label={t('defaults.ignoreInStatus')}
              help={t('defaults.ignoreInStatus.help')}
            />
          </div>
        </FieldGrid>
        <NotificationsBlock
          path={['defaults', 'process', 'notifications']}
          events={PROCESS_EVENTS}
          title={t('notif.title')}
        />
        <JsonField
          path={['defaults', 'process', 'output']}
          label={t('defaults.output')}
          template={[
            {
              file_name: './logs/@GV(CHAIN_ID).log',
              write: ['@GV(PROCESS_ID): @GV(PROCESS_EXEC_ERR_OUTPUT)\n'],
              concat: true,
              maxsize: '10mb'
            }
          ]}
          help={t('defaults.output.help')}
        />
        <OtherKeys path={['defaults', 'process']} known={PROCESS_KEYS} />
      </SettingsCard>
      <OtherKeys path={['defaults']} known={['chain', 'process']} label={t('defaults.other')} />
    </div>
  );
}

/** `timeout: { delay, action }`: a delay, and end or error when it is reached. */
function TimeoutField() {
  const t = useT('config');
  const { config, set } = useConfig();
  const { disabled } = useFormEnv();
  const path = ['defaults', 'process', 'timeout'];
  const value = valueAt(config, path);
  if (value !== undefined && !isObject(value))
    return <JsonField path={path} label={t('defaults.timeout')} help='{ "delay": "1h", "action": "error" }' />;
  const delay = isObject(value) ? value.delay : undefined;
  const action = isObject(value) && typeof value.action === 'string' ? value.action : undefined;
  return (
    <FieldFrame label={t('defaults.timeout')} path={path} deep help={t('defaults.timeout.help')}>
      {ids => (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
          <PlainInput
            id={ids.id}
            label={t('defaults.timeoutDelay')}
            describedBy={ids.describedBy}
            value={delay === undefined ? undefined : String(delay)}
            placeholder={t('defaults.none')}
            onChange={next => {
              if (next === undefined) set(path, undefined);
              else set([...path, 'delay'], /^\d+$/.test(next) ? Number(next) : next);
            }}
          />
          <SegmentedControl
            label={t('defaults.timeoutAction')}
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
