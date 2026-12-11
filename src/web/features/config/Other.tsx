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
import { useT } from '../../i18n/index.ts';

const LOCATION_KEYS = ['planFilePath', 'plan', 'modulesPath', 'executorsPath', 'notifiersPath', 'triggersPath'];

/** Where the plan and the modules are, runnerty.io, and every key no other section shows. */
export function OtherSection() {
  const t = useT('config');
  const { config } = useConfig();
  const plan = valueAt(config, ['general', 'plan']);
  const known = [...Object.keys(GENERAL_KEYS), ...LOCATION_KEYS, 'runnerty.io', 'crypto'];
  const general = valueAt(config, ['general']);
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('other.title')} description={t('other.description')} />
      {general !== undefined && !isObject(general) && <Note tone="error">{t('other.generalNotObject')}</Note>}
      {general === undefined && <Note tone="warning">{t('other.noGeneral')}</Note>}
      <SettingsCard
        title={t('other.locations')}
        description={t('other.locations.description')}
        path="general.planFilePath"
      >
        <PlainField
          path={['general', 'planFilePath']}
          label={t('other.planFile')}
          placeholder={t('other.planFile.placeholder')}
          help={t('other.planFile.help')}
        />
        {plan !== undefined && (
          <JsonField
            path={['general', 'plan']}
            label={t('other.inlinePlan')}
            lines={8}
            help={t('other.inlinePlan.help')}
          />
        )}
        <PlainField
          path={['general', 'modulesPath']}
          label={t('other.modulesPath')}
          placeholder={t('other.modulesPath.placeholder')}
          help={t('other.modulesPath.help')}
        />
        <PlainField path={['general', 'executorsPath']} label={t('other.executorsPath')} placeholder="node_modules" />
        <PlainField path={['general', 'notifiersPath']} label={t('other.notifiersPath')} placeholder="node_modules" />
        <PlainField path={['general', 'triggersPath']} label={t('other.triggersPath')} placeholder="node_modules" />
      </SettingsCard>
      <SettingsCard
        title="Runnerty Platform"
        description={t('other.platform.description')}
        path='general["runnerty.io"]'
      >
        <JsonField path={['general', 'runnerty.io']} label="runnerty.io" />
      </SettingsCard>
      {valueAt(config, ['general', 'crypto']) !== undefined && (
        <SettingsCard title="crypto" description={t('other.crypto')}>
          <JsonField path={['general', 'crypto']} label="crypto" />
        </SettingsCard>
      )}
      <OtherKeys path={['general']} known={known} label={t('other.generalKeys')} />
      <OtherKeys path={[]} known={['general', ...Object.keys(TOP_KEYS)]} label={t('other.configKeys')} />
      <Explain>{t('other.unknownKept')}</Explain>
    </div>
  );
}

/** config.json as text, with the problems validate finds in it. */
export function JsonSection({ path }: { path?: string }) {
  const t = useT('config');
  const common = useT('common');
  const { fileId, diagnostics } = useConfig();
  const dirty = useIsDirty(fileId);
  const editor = useRef<CodeEditorHandle>(null);
  const focus = useCallback((text: string) => (path ? locateDiagnostic(text, { path }, 'config') : null), [path]);
  return (
    <div className="flex flex-col gap-4">
      <SectionHeader title={t('section.json')} description={t('json.description')} />
      <Card className="flex h-[640px] flex-col overflow-hidden">
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-line px-4">
          <h3 className="text-xs font-semibold text-fg">{fileId}</h3>
          {dirty && <Badge icon={<StatusDot status="dirty" size="xs" label={null} />}>{common('file.unsaved')}</Badge>}
        </div>
        <div className="min-h-0 flex-1">
          <FileEditor
            fileId={fileId}
            label={t('json.editor', { file: fileId })}
            focus={focus}
            handle={editor}
            conflictBanner={false}
          />
        </div>
      </Card>
      <Card>
        <header className="flex items-center gap-2 px-4 pt-3.5 pb-3">
          <h3 className="text-[13px] font-semibold text-fg">{t('json.problems')}</h3>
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
          <p className="px-4 pb-4 text-xs text-fg-3">{t('json.clean')}</p>
        )}
      </Card>
    </div>
  );
}
