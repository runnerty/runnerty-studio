import { useEffect, useState } from 'react';
import { FilePlus2, FileText, ShieldCheck } from 'lucide-react';
import type { EnvChange } from '../../../shared/api.ts';
import { errorMessage } from '../../client/client.ts';
import { Badge, Button, Checkbox, Dialog, Skeleton, toast } from '../../ui/index.ts';
import { Note } from '../forms/index.ts';
import { useT } from '../../i18n/index.ts';
import { envApi, envStatusChanged } from './env.tsx';

export type EnvChangeKind = 'from-example' | 'example' | 'gitignore';

const ICONS = { 'from-example': FilePlus2, example: FileText, gitignore: ShieldCheck };
const KEYS = { 'from-example': 'fromExample', example: 'example', gitignore: 'gitignore' } as const;

/**
 * A change of the env file, `.env.example` or `.gitignore`, previewed: the lines it adds (or, for a new file, all of
 * them), then written when confirmed. A value copied from `.env.example` is not shown, only that it is copied.
 */
export function EnvChangeDialog({
  kind,
  open,
  onOpenChange,
  names = []
}: {
  kind: EnvChangeKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** For `.env.example`: the names the project as edited reads (the server adds those of the saved files). */
  names?: string[];
}) {
  const t = useT('project');
  const common = useT('common');
  const [values, setValues] = useState(false);
  const [preview, setPreview] = useState<EnvChange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const namesKey = names.join(',');

  const call = (write: boolean): Promise<EnvChange> =>
    kind === 'from-example'
      ? envApi.fromExample({ values, write })
      : kind === 'example'
        ? envApi.example({ names, write })
        : envApi.gitignore({ write });

  useEffect(() => {
    if (!open) {
      setPreview(null);
      setError(null);
      setValues(false);
      return;
    }
    let live = true;
    setError(null);
    call(false).then(
      change => live && setPreview(change),
      failure => live && setError(errorMessage(failure))
    );
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, kind, values, namesKey]);

  const apply = async () => {
    setBusy(true);
    setError(null);
    try {
      const change = await call(true);
      envStatusChanged(change.status);
      toast({
        tone: 'success',
        title: change.written ? t('change.done', { file: change.file }) : t('change.nothing', { file: change.file }),
        description: change.written ? t('change.done.description', { count: change.lines.length }) : undefined
      });
      onOpenChange(false);
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  };

  const Icon = ICONS[kind];
  const file = preview?.file ?? (kind === 'gitignore' ? '.gitignore' : kind === 'example' ? '.env.example' : '.env');
  const empty = preview !== null && preview.lines.length === 0;
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      size="md"
      icon={<Icon />}
      title={t(`change.${KEYS[kind]}.title`, { file })}
      description={t(`change.${KEYS[kind]}.description`, { file })}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>{common('action.cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!preview || empty} onClick={() => void apply()}>
            {preview?.create ? t('change.create', { file }) : t('change.add', { file })}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-xs text-fg-2">
        {kind === 'from-example' && (
          <div className="flex flex-col gap-1">
            <Checkbox
              label={t('change.values')}
              checked={values}
              onCheckedChange={checked => setValues(checked === true)}
            />
            <p className="pl-6 text-2xs text-fg-3">{t('change.values.hint')}</p>
          </div>
        )}
        {error && <Note tone="error">{error}</Note>}
        {!preview && !error ? (
          <Skeleton className="h-24" />
        ) : preview && empty ? (
          <p>{t('change.empty', { file })}</p>
        ) : preview ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-2xs font-medium text-fg-3">
              {preview.create ? t('change.creates', { file }) : t('change.adds', { count: preview.lines.length, file })}
            </p>
            <ol
              aria-label={t('change.lines', { file })}
              // It scrolls when long: a Tab stop, so the keyboard can scroll it.
              tabIndex={0}
              className="max-h-64 overflow-auto rounded-control border border-line bg-tile px-3 py-2 font-mono text-[12px] leading-5 text-fg"
            >
              {preview.lines.map((line, index) => (
                <li key={index} className="flex min-h-5 items-center gap-2 whitespace-pre">
                  <span>{line.text}</span>
                  {line.copied && <Badge>{t('change.copied')}</Badge>}
                </li>
              ))}
            </ol>
          </div>
        ) : null}
        {kind === 'from-example' && <p className="text-2xs text-fg-3">{t('change.envNote', { file })}</p>}
      </div>
    </Dialog>
  );
}
