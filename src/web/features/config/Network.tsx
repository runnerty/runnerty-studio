import { Globe, KeyRound, Plus, Server, ShieldAlert, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { isObject, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import { Button, Card, EmptyState, IconButton, Input, SegmentedControl, Select, Tooltip } from '../../ui/index.ts';
import { useEnvNames } from '../expr/index.ts';
import { AddButton, Disclosure, FieldFrame, Note, PlainInput, useFormEnv } from '../forms/index.ts';
import { useConfig } from './model.tsx';
import { useT } from '../../i18n/index.ts';
import {
  ChoiceField,
  Explain,
  FieldGrid,
  JsonField,
  NumberField,
  OtherKeys,
  PlainField,
  SecretField,
  SectionHeader,
  SettingsCard,
  SwitchField,
  TimeField
} from './parts.tsx';

const LOCAL_HOSTS = ['127.0.0.1', 'localhost', '::1'];

// ───────────────────────────── Shared pieces ─────────────────────────────

/** Port or Unix socket, and the address it listens on (with a warning when it is not this machine only). */
function ListenFields({ base, defaultPort, what }: { base: JsonPath; defaultPort: number; what: string }) {
  const t = useT('config');
  const { config, set } = useConfig();
  const { disabled } = useFormEnv();
  const value = valueAt(config, base);
  const object = isObject(value) ? value : {};
  const socket = object.unix_socket !== undefined;
  const host = object.host;
  /** Replaces one key by another in place (the file keeps its order). */
  const swap = (from: string, to: string, initial: unknown) => {
    const next: Record<string, unknown> = {};
    let placed = false;
    for (const [key, item] of Object.entries(object)) {
      if (key === from) {
        next[to] = initial;
        placed = true;
      } else if (key !== to) next[key] = item;
    }
    if (!placed) next[to] = initial;
    set(base, next, {
      label: to === 'unix_socket' ? t('listen.historySocket', { what }) : t('listen.historyPort', { what })
    });
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="text-xs font-medium text-fg-2">{t('listen.on')}</span>
        <SegmentedControl
          label={t('listen.onLabel', { what })}
          size="sm"
          value={socket ? 'socket' : 'port'}
          onValueChange={next =>
            next === 'socket'
              ? swap('port', 'unix_socket', '/tmp/runnerty.sock')
              : swap('unix_socket', 'port', defaultPort)
          }
          options={[
            { value: 'port', label: t('listen.port'), disabled },
            { value: 'socket', label: t('listen.socket'), disabled }
          ]}
        />
      </div>
      <FieldGrid>
        {socket ? (
          <PlainField
            path={[...base, 'unix_socket']}
            label={t('listen.socket')}
            placeholder="/tmp/runnerty.sock"
            required
          />
        ) : (
          <NumberField
            path={[...base, 'port']}
            label={t('listen.port')}
            integer
            text
            placeholder={String(defaultPort)}
            help={t('listen.port.help')}
          />
        )}
        {!socket && (
          <PlainField
            path={[...base, 'host']}
            label={t('listen.host')}
            placeholder={t('listen.allInterfaces')}
            help={t('listen.host.help')}
          />
        )}
      </FieldGrid>
      {!socket && host === undefined && <Note tone="warning">{t('listen.noHost')}</Note>}
      {!socket && typeof host === 'string' && host !== '' && !LOCAL_HOSTS.includes(host) && !host.includes('@') && (
        <Note tone="warning">{t('listen.exposed', { host })}</Note>
      )}
    </div>
  );
}

/** HTTPS: ssl with key and cert. */
function TlsFields({ base }: { base: JsonPath }) {
  const t = useT('config');
  const { config } = useConfig();
  const value = valueAt(config, base);
  const object = isObject(value) ? value : {};
  const on = object.ssl === true || object.key !== undefined || object.cert !== undefined;
  return (
    <div className="flex flex-col gap-3">
      <SwitchField path={[...base, 'ssl']} label="HTTPS" help={t('tls.https.help')} />
      {on && (
        <FieldGrid>
          <PlainField path={[...base, 'key']} label={t('tls.key')} placeholder="/etc/ssl/private/runnerty.key" />
          <PlainField path={[...base, 'cert']} label={t('tls.cert')} placeholder="/etc/ssl/certs/runnerty.pem" />
        </FieldGrid>
      )}
    </div>
  );
}

/** `trust_proxy`: hops, an address or subnet, `loopback`, true… */
function TrustProxyField({ path }: { path: JsonPath }) {
  const t = useT('config');
  const { config, set } = useConfig();
  const value = valueAt(config, path);
  const help = t('proxy.help');
  if (Array.isArray(value) || isObject(value)) return <JsonField path={path} label={t('proxy.label')} help={help} />;
  return (
    <FieldFrame label={t('proxy.label')} path={path} help={help}>
      {ids => (
        <PlainInput
          id={ids.id}
          describedBy={ids.describedBy}
          value={value === undefined ? undefined : String(value)}
          placeholder={t('proxy.off')}
          onChange={next =>
            set(
              path,
              next === undefined
                ? undefined
                : /^\d+$/.test(next)
                  ? Number(next)
                  : next === 'true'
                    ? true
                    : next === 'false'
                      ? false
                      : next
            )
          }
        />
      )}
    </FieldFrame>
  );
}

/** `users`: user and password, the password only as `@ENV(NAME)` or a hash of `runnerty hash-password`. */
function UsersField({ path, suggestion }: { path: JsonPath; suggestion: { user: string; env: string } }) {
  const t = useT('config');
  const { config, set } = useConfig();
  const { disabled } = useFormEnv();
  const envNames = useEnvNames();
  const value = valueAt(config, path);
  if (value !== undefined && !Array.isArray(value)) return <JsonField path={path} label={t('users.label')} />;
  const list = Array.isArray(value) ? value : [];
  return (
    <FieldFrame
      label={t('users.label')}
      path={path}
      deep
      help={t.rich('users.help', {
        env: suggestion.env,
        code: text => <code className="font-mono text-fg-2">{text}</code>
      })}
    >
      {() => (
        <div className="flex flex-col gap-1.5">
          {list.length === 0 && <span className="text-2xs text-fg-3">{t('users.none')}</span>}
          {list.map((item, index) => {
            if (!isObject(item))
              return <JsonField key={index} path={[...path, index]} label={t('users.user', { n: index + 1 })} />;
            const password = typeof item.password === 'string' ? item.password : undefined;
            const literal = password !== undefined && password !== '' && !/@G?ENV\(/i.test(password);
            const hash = literal && /^scrypt:/.test(password ?? '');
            return (
              <div key={index} className="flex flex-col gap-1" data-field-path={pathToString([...path, index])}>
                <div className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_minmax(0,150px)_28px] items-center gap-1.5">
                  <Input
                    size="sm"
                    mono
                    aria-label={t('users.user', { n: index + 1 })}
                    placeholder={t('users.userPlaceholder')}
                    value={typeof item.user === 'string' ? item.user : ''}
                    disabled={disabled}
                    onChange={event => set([...path, index, 'user'], event.target.value)}
                  />
                  <Input
                    size="sm"
                    mono
                    aria-label={t('users.password', { n: index + 1 })}
                    placeholder={`@ENV(${suggestion.env})`}
                    value={password ?? ''}
                    disabled={disabled}
                    aria-invalid={literal && !hash}
                    onChange={event => set([...path, index, 'password'], event.target.value)}
                  />
                  <Select
                    size="sm"
                    label={t('users.useEnv')}
                    placeholder=".env…"
                    disabled={disabled || envNames.length === 0}
                    value={undefined}
                    options={envNames.map(name => ({ value: name, label: `@ENV(${name})` }))}
                    onValueChange={name => set([...path, index, 'password'], `@ENV(${name})`)}
                  />
                  <IconButton
                    size="sm"
                    label={t('users.remove', { n: index + 1 })}
                    icon={<X />}
                    disabled={disabled}
                    className="text-fg-3"
                    onClick={() =>
                      set(
                        path,
                        list.filter((_, position) => position !== index),
                        { label: t('users.history.remove') }
                      )
                    }
                  />
                </div>
                {literal && !hash && <Note tone="warning">{t('users.plain')}</Note>}
                {hash && <Explain>{t('users.hash')}</Explain>}
              </div>
            );
          })}
          <AddButton
            disabled={disabled}
            onClick={() =>
              set(path, [...list, { user: suggestion.user, password: `@ENV(${suggestion.env})` }], {
                label: t('users.history.add')
              })
            }
          >
            {t('users.add')}
          </AddButton>
        </div>
      )}
    </FieldFrame>
  );
}

function hasUsers(value: Record<string, unknown>): boolean {
  return Array.isArray(value.users) ? value.users.length > 0 : value.users !== undefined;
}

// ───────────────────────────── Servers ─────────────────────────────

const SERVER_KEYS = [
  'id',
  'endpoint',
  'port',
  'unix_socket',
  'host',
  'apikey',
  'users',
  'ssl',
  'key',
  'cert',
  'trust_proxy',
  'limit_req',
  'login_max_attempts',
  'login_block_time'
];

/** `general.servers`: the HTTP servers that server triggers listen on. */
export function ServersSection() {
  const t = useT('config');
  const { config, set, writable } = useConfig();
  const base: JsonPath = ['general', 'servers'];
  const value = valueAt(config, base);
  const list = Array.isArray(value) ? value : [];
  const add = () => {
    const ids = list.map(item => (isObject(item) ? item.id : undefined));
    let id = 'hooks';
    for (let n = 2; ids.includes(id); n++) id = `hooks_${n}`;
    const ports = list.map(item => (isObject(item) ? item.port : undefined));
    let port = 8080;
    while (ports.includes(port)) port++;
    set(
      base,
      [...list, { id, port, host: '127.0.0.1', endpoint: `/${id}`, apikey: `@ENV(${id.toUpperCase()}_APIKEY)` }],
      { label: t('servers.history.add', { id }) }
    );
  };
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title={t('section.servers')}
        description={t('servers.description')}
        actions={
          <Button icon={<Plus />} disabled={!writable} onClick={add}>
            {t('servers.add')}
          </Button>
        }
      />
      {value !== undefined && !Array.isArray(value) ? (
        <JsonField path={base} label={t('section.servers')} />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Server />}
            title={t('servers.empty.title')}
            description={t('servers.empty.description')}
          />
        </Card>
      ) : (
        list.map((item, index) =>
          isObject(item) ? (
            <ServerCard key={index} index={index} value={item} />
          ) : (
            <JsonField key={index} path={[...base, index]} label={t('servers.server', { n: index + 1 })} />
          )
        )
      )}
    </div>
  );
}

function ServerCard({ index, value }: { index: number; value: Record<string, unknown> }) {
  const t = useT('config');
  const { set, writable, editor } = useConfig();
  const base: JsonPath = ['general', 'servers', index];
  const id = typeof value.id === 'string' ? value.id : `#${index + 1}`;
  const open = !hasUsers(value) && (value.apikey === undefined || value.apikey === '');
  const triggers = editor.project.chains.filter(chain =>
    (Array.isArray(chain.value?.triggers) ? chain.value.triggers : []).some(
      trigger => isObject(trigger) && isObject(trigger.server) && trigger.server.id === value.id
    )
  );
  return (
    <SettingsCard
      path={`general.servers[${index}]`}
      icon={<Server />}
      title={
        <span className="flex min-w-0 items-center gap-2">
          <span className="font-mono">{id}</span>
          <span className="truncate text-xs font-normal text-fg-3">
            {triggers.length
              ? t('servers.startedBy', { chains: triggers.map(chain => chain.id).join(', ') })
              : t('servers.noChain')}
          </span>
        </span>
      }
      actions={
        <>
          <Tooltip content={t('servers.removeHint')}>
            <IconButton
              size="sm"
              label={t('servers.removeOf', { id })}
              icon={<Trash2 />}
              disabled={!writable}
              onClick={() => set(base, undefined, { label: t('servers.history.remove', { id }) })}
            />
          </Tooltip>
        </>
      }
    >
      <FieldGrid>
        <PlainField path={[...base, 'id']} label={t('servers.id')} required help={t('servers.id.help')} />
        <PlainField
          path={[...base, 'endpoint']}
          label={t('servers.endpoint')}
          required
          placeholder="/hooks"
          help={t('servers.endpoint.help')}
        />
      </FieldGrid>
      <ListenFields base={base} defaultPort={8080} what={t('servers.serverId', { id })} />
      <Group title={t('servers.auth')} icon={<KeyRound />}>
        {open && <Note tone="warning">{t('servers.open')}</Note>}
        <SecretField path={[...base, 'apikey']} label={t('servers.apikey')} help={t('servers.apikey.help')} />
        <UsersField path={[...base, 'users']} suggestion={{ user: 'hooks', env: 'HOOKS_PASSWORD_HASH' }} />
      </Group>
      <TlsFields base={base} />
      <Disclosure label={t('servers.moreOptions')} count={4}>
        <FieldGrid>
          <TrustProxyField path={[...base, 'trust_proxy']} />
          <PlainField path={[...base, 'limit_req']} label={t('net.maxBody')} placeholder="100kb" />
          <NumberField
            path={[...base, 'login_max_attempts']}
            label={t('net.loginAttempts')}
            integer
            text
            placeholder="5"
            help={t('net.loginAttempts.help')}
          />
          <TimeField path={[...base, 'login_block_time']} label={t('net.loginBlock')} placeholder="15m" />
        </FieldGrid>
      </Disclosure>
      <OtherKeys path={base} known={SERVER_KEYS} />
    </SettingsCard>
  );
}

function Group({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-3.5">
      <h4 className="flex items-center gap-1.5 text-xs font-semibold text-fg [&_svg]:size-3.5 [&_svg]:text-fg-3">
        {icon}
        {title}
      </h4>
      {children}
    </div>
  );
}

// ───────────────────────────── API ─────────────────────────────

const API_KEYS = [
  'port',
  'unix_socket',
  'host',
  'users',
  'secret',
  'basePath',
  'token_expiration_time',
  'ssl',
  'key',
  'cert',
  'trust_proxy',
  'limit_req',
  'log_display_level',
  'login_max_attempts',
  'login_block_time',
  'cors',
  'chainsFieldsResponse',
  'processFieldsResponse'
];

/** `general.api`: the HTTP API of the engine (started only with users). */
export function ApiSection() {
  const t = useT('config');
  const { config, set, writable } = useConfig();
  const base: JsonPath = ['general', 'api'];
  const value = valueAt(config, base);
  const header = (
    <SectionHeader
      title={t('section.api')}
      description={t('api.description')}
      actions={
        value !== undefined ? (
          <Button
            icon={<Trash2 />}
            disabled={!writable}
            onClick={() => set(base, undefined, { label: t('api.history.remove') })}
          >
            {t('api.remove')}
          </Button>
        ) : undefined
      }
    />
  );
  if (value === undefined)
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Card>
          <EmptyState
            compact
            icon={<Globe />}
            title={t('api.off.title')}
            description={t('api.off.description')}
            actions={
              <Button
                icon={<Plus />}
                disabled={!writable}
                onClick={() =>
                  set(
                    base,
                    {
                      port: 3456,
                      host: '127.0.0.1',
                      users: [{ user: 'ops', password: '@ENV(RUNNERTY_API_PASSWORD_HASH)' }],
                      secret: '@ENV(RUNNERTY_API_SECRET)'
                    },
                    { label: t('api.add') }
                  )
                }
              >
                {t('api.add')}
              </Button>
            }
          />
        </Card>
      </div>
    );
  if (!isObject(value))
    return (
      <div className="flex flex-col gap-4">
        {header}
        <JsonField path={base} label={t('section.api')} />
      </div>
    );
  const secret = value.secret;
  const token = value.token_expiration_time;
  return (
    <div className="flex flex-col gap-4">
      {header}
      <SettingsCard title={t('api.listening')} icon={<Globe />} path="general.api.port">
        <ListenFields base={base} defaultPort={3456} what={t('section.api')} />
        <PlainField
          path={[...base, 'basePath']}
          label={t('api.basePath')}
          placeholder="/runnerty"
          help={t('api.basePath.help')}
        />
      </SettingsCard>
      <SettingsCard title={t('api.auth')} icon={<ShieldAlert />} path="general.api.users">
        {!hasUsers(value) && <Note tone="warning">{t('api.noUsers')}</Note>}
        <UsersField path={[...base, 'users']} suggestion={{ user: 'ops', env: 'RUNNERTY_API_PASSWORD_HASH' }} />
        <SecretField
          path={[...base, 'secret']}
          label={t('api.secret')}
          help={t('api.secret.help')}
          note={secret === undefined ? t('api.secret.notSet') : undefined}
          noteTone="warning"
        />
        <FieldGrid>
          <TimeField
            path={[...base, 'token_expiration_time']}
            label={t('api.tokenLifetime')}
            placeholder="12h"
            help={t('api.tokenLifetime.help')}
            note={token === 0 || token === '0' ? t('api.tokenNever') : undefined}
            noteTone="warning"
          />
          <NumberField
            path={[...base, 'login_max_attempts']}
            label={t('net.loginAttempts')}
            integer
            text
            placeholder="5"
            help={t('net.loginAttempts.help')}
          />
          <TimeField path={[...base, 'login_block_time']} label={t('net.loginBlock')} placeholder="15m" />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard title={t('api.tls')} path="general.api.ssl">
        <TlsFields base={base} />
        <FieldGrid>
          <TrustProxyField path={[...base, 'trust_proxy']} />
          <PlainField path={[...base, 'limit_req']} label={t('net.maxBody')} placeholder="20mb" />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard title={t('api.more')} path="general.api.log_display_level">
        <ChoiceField
          path={[...base, 'log_display_level']}
          label={t('api.requestLog')}
          options={['combined', 'common', 'dev', 'short', 'tiny', 'silent'].map(item => ({ value: item }))}
          help={t('api.requestLog.help')}
        />
        <JsonField path={[...base, 'cors']} label="CORS" help={t('api.cors.help')} />
        <FieldGrid>
          <JsonField
            path={[...base, 'chainsFieldsResponse']}
            label={t('api.chainFields')}
            help={t('api.chainFields.help')}
          />
          <JsonField path={[...base, 'processFieldsResponse']} label={t('api.processFields')} />
        </FieldGrid>
        <OtherKeys path={base} known={API_KEYS} />
      </SettingsCard>
    </div>
  );
}
