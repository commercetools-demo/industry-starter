'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import Icon from '@/components/ui/Icon';
import { useBadgeUpload } from '@/hooks/useBadgeUpload';

/**
 * "Scan my badge" (D-063): opens the phone's camera (`capture="environment"`, the back camera; a computer shows a file picker), shows
 * the photo, and uploads it. `onChange(true)` once the photo is stored on the bag, `false` while there is none. Retake replaces it.
 */
export default function BadgeCapture({ onChange }: { onChange: (uploaded: boolean) => void }) {
  const t = useTranslations('instore.checkout.badge');
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const { state, errorCode, upload } = useBadgeUpload();
  const [preview, setPreview] = useState<string | null>(null);

  // The preview is a local object URL: release it when it changes or the component goes away.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setPreview(URL.createObjectURL(file));
    onChange(false);
    onChange(await upload(file));
    if (input.current) input.current.value = '';
  };

  const message =
    errorCode === 'badge_upload_unavailable' ? t('unavailable') : errorCode === 'badge_image_invalid' ? t('invalid') : t('failed');

  return (
    <div className="flex flex-col gap-2.5" data-testid="badge-capture">
      <input
        ref={input}
        id={inputId}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        data-testid="badge-input"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {preview ? (
        <div className="flex items-center gap-3 rounded-field bg-[var(--instore-green-bg)] p-2.5 text-[14px]">
          {/* A local object URL of the shopper's own photo: next/image cannot load it. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={preview} alt={t('previewAlt')} className="h-16 w-24 shrink-0 rounded-[10px] object-cover" data-testid="badge-preview" />
          <div className="flex min-w-0 flex-1 flex-col gap-0.5" role="status" aria-live="polite">
            {state === 'uploading' ? <b>{t('uploading')}</b> : null}
            {state === 'done' ? (
              <b className="flex items-center gap-1.5 text-[var(--instore-green-ink)]">
                <Icon name="check" size={16} />
                {t('done')}
              </b>
            ) : null}
            {state === 'error' ? (
              <b className="text-danger-text" data-testid="badge-error">
                {message}
              </b>
            ) : null}
          </div>
          <label htmlFor={inputId} className="shrink-0 cursor-pointer rounded-pill border-[1.5px] border-ink px-3.5 py-2 text-[14px] font-bold">
            {t('retake')}
          </label>
        </div>
      ) : (
        <label
          htmlFor={inputId}
          className="flex min-h-16 cursor-pointer items-center justify-center gap-2.5 rounded-field border-[1.5px] border-dashed border-accent bg-[color:color-mix(in_srgb,var(--accent)_12%,var(--canvas))] text-[16px] font-bold text-accent-press"
          data-testid="badge-take"
        >
          <Icon name="camera" size={22} />
          {t('take')}
        </label>
      )}
      <p className="m-0 text-[12.5px] text-ink-3">{t('note')}</p>
    </div>
  );
}
