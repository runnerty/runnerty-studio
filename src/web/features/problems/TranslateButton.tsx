import { Languages } from 'lucide-react';
import { useT } from '../../i18n/index.ts';
import { useEngineTranslation } from '../../lib/engine-translation.ts';
import { Button, Spinner, Tooltip } from '../../ui/index.ts';
import type { ButtonProps } from '../../ui/index.ts';

/**
 * Turns the translation of what the engine says on and off (lib/engine-translation.ts). It is there only where
 * the browser can translate on the device into the language of the Studio (Chrome and Edge); elsewhere, and in
 * English, it renders nothing.
 */
export function TranslateButton({ size = 'sm' }: { size?: ButtonProps['size'] }) {
  const t = useT('problems');
  const { support, active, busy, progress, failed, enable, cancel, disable } = useEngineTranslation();
  if (support !== 'ready') return null;
  const label = active
    ? t('translate.original')
    : busy
      ? progress !== null && progress < 1
        ? t('translate.downloading', { percent: Math.round(progress * 100) })
        : t('translate.preparing')
      : t('translate.on');
  return (
    <Tooltip
      content={
        busy
          ? t('translate.cancelHint')
          : failed
            ? t('translate.failed')
            : active
              ? t('translate.activeHint')
              : t('translate.hint')
      }
    >
      <Button
        size={size}
        icon={busy ? <Spinner /> : <Languages />}
        aria-pressed={active}
        aria-busy={busy || undefined}
        onClick={() => (busy ? cancel() : active ? disable() : void enable())}
      >
        {label}
      </Button>
    </Tooltip>
  );
}
