'use client';

import { useCallback, useState } from 'react';
import { ApiError, fetchJson } from '@/hooks/fetcher';
import { shrinkBadgePhoto } from '@/lib/instore/badge-image';

export type BadgeUploadState = 'idle' | 'uploading' | 'done' | 'error';

/**
 * The In-store badge photo (D-063): shrinks the photo, then `POST /api/instore/badge` with the photo as the body. The server stores the
 * photo and writes its URL into the bag; the browser never sees the URL. `errorCode` is the server's code (for the message).
 */
export function useBadgeUpload() {
  const [state, setState] = useState<BadgeUploadState>('idle');
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const upload = useCallback(async (photo: Blob): Promise<boolean> => {
    setState('uploading');
    setErrorCode(null);
    try {
      const small = await shrinkBadgePhoto(photo);
      // The photo is the body (not multipart: the request guard refuses form body types).
      await fetchJson<{ ok: true }>('/api/instore/badge', { method: 'POST', headers: { 'Content-Type': small.type || 'image/jpeg' }, body: small });
      setState('done');
      return true;
    } catch (e) {
      setErrorCode(e instanceof ApiError ? e.code : 'internal_error');
      setState('error');
      return false;
    }
  }, []);
  const reset = useCallback(() => {
    setState('idle');
    setErrorCode(null);
  }, []);
  return { state, errorCode, upload, reset };
}
