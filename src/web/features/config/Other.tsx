import { useCallback, useRef } from 'react';
import { isObject, valueAt } from '../../../shared/jsonedit.ts';
import { Badge, Card, StatusDot } from '../../ui/index.ts';
import type { CodeEditorHandle } from '../../ui/index.ts';
import { currentText, useDocuments, useIsDirty } from '../../store/documents.ts';
import { locateDiagnostic } from '../../lib/locate.ts';
import { FileEditor } from '../editor/FileEditor.tsx';
import { DiagnosticList } from '../problems/DiagnosticList.tsx';
import { Note } from '../forms/index.ts';
import { useConfig } from './model.tsx';
import { Explain, JsonField, OtherKeys, PlainField, SectionHeader, SettingsCard } from './parts.tsx';
import { GENERAL_KEYS, TOP_KEYS } from './sections.ts';

const LOCATION_KEYS = ['planFilePath', 'plan', 'modulesPath', 'executorsPath', 'notifiersPath', 'triggersPath'];

/** Where the plan and the modules are, runnerty.io, and every key no other section shows. */
export function OtherSection() {
  const { config } = useConfig();
  const plan = valueAt(config, ['general', 'plan']);
  const known = [...Object.keys(GENERAL_KEYS), ...LOCATION_KEYS, 'runnerty.io', 'crypto'];
  const general = valueAt(config, ['general']);
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="Other"
        description="Where the plan and the modules are, Runnerty Platform, and the keys no other section shows: kept as written."
      />
      {general !== undefined && !isObject(general) && (
        <Note tone="error">"general" is not an object: the engine refuses the config. Fix it in the JSON view.</Note>
      )}
      {general === undefined && (
        <Note tone="warning">There is no "general": the engine requires it (it may be empty).</Note>
      )}
      <SettingsCard
        title="Locations"
        description="Relative paths resolve from the working directory: write them absolute."
        path="general.planFilePath"
      >
        <PlainField
          path={['general', 'planFilePath']}
          label="Plan file"
          placeholder="plan.json next to the config"
          help="The plan's path or URL. runnerty -p overrides it."
        />
        {plan !== undefined && (
          <JsonField
            path={['general', 'plan']}
            label="Inline plan"
            lines={8}
            help="The plan written in the config. Its chains are edited in Chains."
          />
        )}
        <PlainField
          path={['general', 'modulesPath']}
          label="Modules path"
          placeholder="the config folder"
          help="The folder that contains node_modules with the modules (parents are searched too)."
        />
        <PlainField path={['general', 'executorsPath']} label="Executors path" placeholder="node_modules" />
        <PlainField path={['general', 'notifiersPath']} label="Notifiers path" placeholder="node_modules" />
        <PlainField path={['general', 'triggersPath']} label="Triggers path" placeholder="node_modules" />
      </SettingsCard>
      <SettingsCard
        title="Runnerty Platform"
        description="general['runnerty.io']: apikey (required, through @ENV), disable, host, healthChecker, remoteControl, syncPlan, debug."
        path='general["runnerty.io"]'
      >
        <JsonField path={['general', 'runnerty.io']} label="runnerty.io" />
      </SettingsCard>
      {valueAt(config, ['general', 'crypto']) !== undefined && (
        <SettingsCard title="crypto" description="Legacy: not used by Runnerty 4. It can be removed.">
          <JsonField path={['general', 'crypto']} label="crypto" />
        </SettingsCard>
      )}
      <OtherKeys path={['general']} known={known} label="Other keys of general (JSON)" />
      <OtherKeys path={[]} known={['general', ...Object.keys(TOP_KEYS)]} label="Other keys of the config (JSON)" />
      <Explain>Unknown keys are kept as they are: the forms never drop what they do not show.</Explain>
    </div>
  );
}

/** config.json as text, with the problems validate finds in it. */
export function JsonSection({ path }: { path?: string }) {
  const { fileId, diagnostics } = useConfig();
  const dirty = useIsDirty(fileId);
  const editor = useRef<CodeEditorHandle>(null);
  const focus = useCallback((text: string) => (path ? locateDiagnostic(text, { path }, 'config') : null), [path]);
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader
        title="JSON"
        description="The file as text. Every form writes here; what you type here shows in the forms."
      />
      <Card className="flex h-[640px] flex-col overflow-hidden">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
          <h3 className="text-xs font-semibold text-fg">{fileId}</h3>
          {dirty && <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>unsaved</Badge>}
        </div>
        <div className="min-h-0 flex-1">
          <FileEditor
            fileId={fileId}
            label={`JSON of ${fileId}`}
            focus={focus}
            handle={editor}
            conflictBanner={false}
          />
        </div>
      </Card>
      <Card>
        <header className="flex items-center gap-2 px-4 pt-3.5 pb-3">
          <h3 className="text-[13px] font-semibold text-fg">Problems in this file</h3>
          <Badge tone={diagnostics.some(d => d.level === 'error') ? 'error' : 'neutral'}>{diagnostics.length}</Badge>
        </header>
        {diagnostics.length ? (
          <div className="border-t border-line">
            <DiagnosticList
              diagnostics={diagnostics}
              onSelect={d => {
                const text = currentText(useDocuments.getState(), fileId);
                if (!text) return;
                const at = locateDiagnostic(text, d, 'config');
                if (at) editor.current?.select(at.from, at.to);
              }}
            />
          </div>
        ) : (
          <p className="px-4 pb-4 text-xs text-fg-3">runnerty validate has nothing to say about it.</p>
        )}
      </Card>
    </div>
  );
}
