import { Globe, KeyRound, Plus, Server, ShieldAlert, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { isObject, pathToString, valueAt, type JsonPath } from '../../../shared/jsonedit.ts';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  Tooltip
} from '../../ui/index.ts';
import { useEnvNames } from '../expr/index.ts';
import { AddButton, Disclosure, FieldFrame, Note, PlainInput, useFormEnv } from '../forms/index.ts';
import { useConfig } from './model.tsx';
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
    set(base, next, { label: `${what}: listen on ${to === 'unix_socket' ? 'a Unix socket' : 'a port'}` });
  };
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3">
        <span className="text-xs font-medium text-fg-2">Listens on</span>
        <SegmentedControl
          label={`${what} listens on`}
          size="sm"
          value={socket ? 'socket' : 'port'}
          onValueChange={next =>
            next === 'socket'
              ? swap('port', 'unix_socket', '/tmp/runnerty.sock')
              : swap('unix_socket', 'port', defaultPort)
          }
          options={[
            { value: 'port', label: 'Port', disabled },
            { value: 'socket', label: 'Unix socket', disabled }
          ]}
        />
      </div>
      <FieldGrid>
        {socket ? (
          <PlainField path={[...base, 'unix_socket']} label="Unix socket" placeholder="/tmp/runnerty.sock" required />
        ) : (
          <NumberField
            path={[...base, 'port']}
            label="Port"
            integer
            text
            placeholder={String(defaultPort)}
            help="A number, or @ENV(NAME) with one."
          />
        )}
        {!socket && (
          <PlainField
            path={[...base, 'host']}
            label="Host"
            placeholder="all interfaces"
            help="127.0.0.1: this machine only (or behind a local proxy)."
          />
        )}
      </FieldGrid>
      {!socket && host === undefined && (
        <Note tone="warning">
          No host: it listens on every interface, reachable from other machines. Write 127.0.0.1 unless it must be
          reached from outside.
        </Note>
      )}
      {!socket && typeof host === 'string' && host !== '' && !LOCAL_HOSTS.includes(host) && !host.includes('@') && (
        <Note tone="warning">
          It listens on {host}: reachable from other machines. Keep authentication on, and TLS when it is exposed
          directly.
        </Note>
      )}
    </div>
  );
}

/** HTTPS: ssl with key and cert. */
function TlsFields({ base }: { base: JsonPath }) {
  const { config } = useConfig();
  const value = valueAt(config, base);
  const object = isObject(value) ? value : {};
  const on = object.ssl === true || object.key !== undefined || object.cert !== undefined;
  return (
    <div className="flex flex-col gap-3">
      <SwitchField
        path={[...base, 'ssl']}
        label="HTTPS"
        help="With ssl, key and cert are required: there is no HTTP fallback."
      />
      {on && (
        <FieldGrid>
          <PlainField path={[...base, 'key']} label="Key file" placeholder="/etc/ssl/private/runnerty.key" />
          <PlainField path={[...base, 'cert']} label="Certificate file" placeholder="/etc/ssl/certs/runnerty.pem" />
        </FieldGrid>
      )}
    </div>
  );
}

/** `trust_proxy`: hops, an address or subnet, `loopback`, true… */
function TrustProxyField({ path }: { path: JsonPath }) {
  const { config, set } = useConfig();
  const value = valueAt(config, path);
  const help =
    'The proxies in front of it: 1 (hops), an address or subnet, loopback. Without it, behind a proxy every client shares one address and one login limit.';
  if (Array.isArray(value) || isObject(value)) return <JsonField path={path} label="Trust proxy" help={help} />;
  return (
    <FieldFrame label="Trust proxy" path={path} help={help}>
      {ids => (
        <PlainInput
          id={ids.id}
          describedBy={ids.describedBy}
          value={value === undefined ? undefined : String(value)}
          placeholder="off"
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
  const { config, set } = useConfig();
  const { disabled } = useFormEnv();
  const envNames = useEnvNames();
  const value = valueAt(config, path);
  if (value !== undefined && !Array.isArray(value)) return <JsonField path={path} label="Users" />;
  const list = Array.isArray(value) ? value : [];
  return (
    <FieldFrame
      label="Users"
      path={path}
      deep
      help={
        <>
          Passwords as a hash in .env: run <code className="font-mono text-fg-2">runnerty hash-password</code>, add{' '}
          <code className="font-mono text-fg-2">{suggestion.env}=scrypt:…</code> to .env yourself and write{' '}
          <code className="font-mono text-fg-2">@ENV({suggestion.env})</code>.
        </>
      }
    >
      {() => (
        <div className="flex flex-col gap-1.5">
          {list.length === 0 && <span className="text-2xs text-fg-3">No users.</span>}
          {list.map((item, index) => {
            if (!isObject(item)) return <JsonField key={index} path={[...path, index]} label={`User ${index + 1}`} />;
            const password = typeof item.password === 'string' ? item.password : undefined;
            const literal = password !== undefined && password !== '' && !/@G?ENV\(/i.test(password);
            const hash = literal && /^scrypt:/.test(password ?? '');
            return (
              <div key={index} className="flex flex-col gap-1" data-field-path={pathToString([...path, index])}>
                <div className="grid grid-cols-[minmax(0,140px)_minmax(0,1fr)_minmax(0,150px)_28px] items-center gap-1.5">
                  <Input
                    size="sm"
                    mono
                    aria-label={`User ${index + 1}`}
                    placeholder="user"
                    value={typeof item.user === 'string' ? item.user : ''}
                    disabled={disabled}
                    onChange={event => set([...path, index, 'user'], event.target.value)}
                  />
                  <Input
                    size="sm"
                    mono
                    aria-label={`Password of user ${index + 1}`}
                    placeholder={`@ENV(${suggestion.env})`}
                    value={password ?? ''}
                    disabled={disabled}
                    aria-invalid={literal && !hash}
                    onChange={event => set([...path, index, 'password'], event.target.value)}
                  />
                  <Select
                    size="sm"
                    label="Use a variable of .env"
                    placeholder=".env…"
                    disabled={disabled || envNames.length === 0}
                    value={undefined}
                    options={envNames.map(name => ({ value: name, label: `@ENV(${name})` }))}
                    onValueChange={name => set([...path, index, 'password'], `@ENV(${name})`)}
                  />
                  <IconButton
                    size="sm"
                    label={`Remove user ${index + 1}`}
                    icon={<X />}
                    disabled={disabled}
                    className="text-fg-3"
                    onClick={() =>
                      set(
                        path,
                        list.filter((_, position) => position !== index),
                        { label: 'Remove a user' }
                      )
                    }
                  />
                </div>
                {literal && !hash && (
                  <Note tone="warning">
                    A plain password in config.json: anyone who reads the file can log in. Store a hash in .env.
                  </Note>
                )}
                {hash && <Explain>A hash: it works, but keep it in .env too.</Explain>}
              </div>
            );
          })}
          <AddButton
            disabled={disabled}
            onClick={() =>
              set(path, [...list, { user: suggestion.user, password: `@ENV(${suggestion.env})` }], {
                label: 'Add a user'
              })
            }
          >
            Add user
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
      { label: `Add server ${id}` }
    );
  };
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Servers"
        description="general.servers: HTTP servers for server triggers (webhooks). The body and query of a request become values of the execution: data, never command text."
        actions={
          <Button icon={<Plus />} disabled={!writable} onClick={add}>
            Add server
          </Button>
        }
      />
      {value !== undefined && !Array.isArray(value) ? (
        <JsonField path={base} label="Servers" />
      ) : list.length === 0 ? (
        <Card>
          <EmptyState
            compact
            icon={<Server />}
            title="No servers"
            description="A chain that starts with a request (a webhook) needs a server here and a server trigger."
          />
        </Card>
      ) : (
        list.map((item, index) =>
          isObject(item) ? (
            <ServerCard key={index} index={index} value={item} />
          ) : (
            <JsonField key={index} path={[...base, index]} label={`Server ${index + 1}`} />
          )
        )
      )}
    </div>
  );
}

function ServerCard({ index, value }: { index: number; value: Record<string, unknown> }) {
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
      title={<span className="font-mono">{id}</span>}
      description={
        triggers.length
          ? `Started by ${triggers.map(chain => chain.id).join(', ')}`
          : 'No chain starts from it yet (a server trigger with server.id).'
      }
      actions={
        <>
          {typeof value.endpoint === 'string' && <Badge mono>{value.endpoint}</Badge>}
          <Tooltip content="Remove the server">
            <IconButton
              size="sm"
              label={`Remove the server ${id}`}
              icon={<Trash2 />}
              disabled={!writable}
              onClick={() => set(base, undefined, { label: `Remove server ${id}` })}
            />
          </Tooltip>
        </>
      }
    >
      <FieldGrid>
        <PlainField
          path={[...base, 'id']}
          label="Id"
          required
          help="Server triggers name it in server.id: renaming it here does not change them."
        />
        <PlainField
          path={[...base, 'endpoint']}
          label="Endpoint"
          required
          placeholder="/hooks"
          help="Base path of its routes."
        />
      </FieldGrid>
      <ListenFields base={base} defaultPort={8080} what={`Server ${id}`} />
      <Group title="Authentication" icon={<KeyRound />}>
        {open && <Note tone="warning">Neither an apikey nor users: it accepts any request. Set one of them.</Note>}
        <SecretField
          path={[...base, 'apikey']}
          label="API key"
          help="Sent in the header x-api-key (or the query api_key). An empty value stops the start."
        />
        <UsersField path={[...base, 'users']} suggestion={{ user: 'hooks', env: 'HOOKS_PASSWORD_HASH' }} />
      </Group>
      <TlsFields base={base} />
      <Disclosure label="More options" count={4}>
        <FieldGrid>
          <TrustProxyField path={[...base, 'trust_proxy']} />
          <PlainField path={[...base, 'limit_req']} label="Max body" placeholder="100kb" />
          <NumberField
            path={[...base, 'login_max_attempts']}
            label="Login max attempts"
            integer
            text
            placeholder="5"
            help="Failed logins before a block. 0: no limit."
          />
          <TimeField path={[...base, 'login_block_time']} label="Login block time" placeholder="15m" />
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
  const { config, set, writable } = useConfig();
  const base: JsonPath = ['general', 'api'];
  const value = valueAt(config, base);
  const header = (
    <SectionHeader
      title="API"
      description="general.api: the HTTP API of the engine (chains, processes, forceStart). It starts only when it has users."
      actions={
        value !== undefined ? (
          <Button
            icon={<Trash2 />}
            disabled={!writable}
            onClick={() => set(base, undefined, { label: 'Remove the API' })}
          >
            Remove API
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
            title="The API is off"
            description="Add it to control chains over HTTP. It starts on 127.0.0.1 with a user whose password hash and token secret come from .env."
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
                    { label: 'Add the API' }
                  )
                }
              >
                Add the API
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
        <JsonField path={base} label="API" />
      </div>
    );
  const secret = value.secret;
  const token = value.token_expiration_time;
  return (
    <div className="flex flex-col gap-4">
      {header}
      <SettingsCard title="Listening" icon={<Globe />} path="general.api.port">
        <ListenFields base={base} defaultPort={3456} what="API" />
        <PlainField
          path={[...base, 'basePath']}
          label="Base path"
          placeholder="/runnerty"
          help="A prefix of every route, for a proxy."
        />
      </SettingsCard>
      <SettingsCard title="Authentication" icon={<ShieldAlert />} path="general.api.users">
        {!hasUsers(value) && <Note tone="warning">No users: the API does not start.</Note>}
        <UsersField path={[...base, 'users']} suggestion={{ user: 'ops', env: 'RUNNERTY_API_PASSWORD_HASH' }} />
        <SecretField
          path={[...base, 'secret']}
          label="Token secret"
          help="Signs the tokens: a long random value from .env (openssl rand -hex 32). Without it, tokens die at each restart."
          note={secret === undefined ? 'Not set: tokens die at each restart.' : undefined}
          noteTone="warning"
        />
        <FieldGrid>
          <TimeField
            path={[...base, 'token_expiration_time']}
            label="Token lifetime"
            placeholder="12h"
            help="Seconds or a time text. Keep the default unless you need another."
            note={token === 0 || token === '0' ? 'Tokens never expire: avoid it.' : undefined}
            noteTone="warning"
          />
          <NumberField
            path={[...base, 'login_max_attempts']}
            label="Login max attempts"
            integer
            text
            placeholder="5"
            help="Failed logins before a block. 0: no limit."
          />
          <TimeField path={[...base, 'login_block_time']} label="Login block time" placeholder="15m" />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard title="TLS and proxy" path="general.api.ssl">
        <TlsFields base={base} />
        <FieldGrid>
          <TrustProxyField path={[...base, 'trust_proxy']} />
          <PlainField path={[...base, 'limit_req']} label="Max body" placeholder="20mb" />
        </FieldGrid>
      </SettingsCard>
      <SettingsCard title="More" path="general.api.log_display_level">
        <ChoiceField
          path={[...base, 'log_display_level']}
          label="Request log"
          options={['combined', 'common', 'dev', 'short', 'tiny', 'silent'].map(item => ({ value: item }))}
          help="The format of the log of requests (dev by default)."
        />
        <JsonField
          path={[...base, 'cors']}
          label="CORS"
          help="Cross-origin access: origin, methods, allowedHeaders… None by default."
        />
        <FieldGrid>
          <JsonField
            path={[...base, 'chainsFieldsResponse']}
            label="Fields of chains"
            help="The whole list of fields returned."
          />
          <JsonField path={[...base, 'processFieldsResponse']} label="Fields of processes" />
        </FieldGrid>
        <OtherKeys path={base} known={API_KEYS} />
      </SettingsCard>
    </div>
  );
}
