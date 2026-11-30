import 'server-only';

export const UPLOAD_TIMEOUT_MS = 15_000;
export const BADGE_MAX_BYTES = 5 * 1024 * 1024;
export const BADGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

/** True when the badge upload service is configured (`BADGE_UPLOAD_URL`). */
export function badgeUploadConfigured(): boolean {
  return Boolean(process.env.BADGE_UPLOAD_URL);
}

/**
 * Uploads a badge photo to the owner's storage service (GCP) and returns the stored image's URL, or why it failed (unset URL,
 * error status, timeout, network error, an answer without an https `url`); every failure is logged as `instore_badge_upload_failed`. This is the one place that knows the service's contract, so the real API
 * replaces only this function. Contract (Q-R-10): `POST BADGE_UPLOAD_URL` with the image as the raw body and its
 * `Content-Type` (image/jpeg, image/png, image/gif or image/webp; the service answers 415 for a multipart body), optional
 * `Authorization: Bearer BADGE_UPLOAD_TOKEN`. The answer is assumed to be 2xx JSON `{ "url": "https://..." }` (not yet confirmed).
 * Never logs the image or a stored URL: a badge is personal data.
 */
/** Why an upload failed, for the log and (outside production) the route's answer. Never contains the image; stored URLs are redacted. */
export interface BadgeUploadFailure {
  reason: 'not_configured' | 'http_status' | 'bad_answer' | 'timeout' | 'network';
  /** The service's HTTP status, when it answered. */
  status?: number;
  /** The start of the service's answer (at most 500 characters, https URLs replaced), or the network error's message. */
  detail?: string;
}

export type BadgeUploadResult = { ok: true; url: string } | ({ ok: false } & BadgeUploadFailure);

const redact = (text: string): string => text.replace(/https:\/\/\S+/g, '[url]').slice(0, 500);

function failed(failure: BadgeUploadFailure): BadgeUploadResult {
  console.warn(JSON.stringify({ event: 'instore_badge_upload_failed', ...failure }));
  return { ok: false, ...failure };
}

export async function uploadBadgeImage(file: Blob): Promise<BadgeUploadResult> {
  const url = process.env.BADGE_UPLOAD_URL;
  if (!url) return failed({ reason: 'not_configured' });
  const token = process.env.BADGE_UPLOAD_TOKEN;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': file.type || 'image/jpeg', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: file,
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    if (!res.ok) return failed({ reason: 'http_status', status: res.status, detail: redact(text) });
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      return failed({ reason: 'bad_answer', status: res.status, detail: `not JSON: ${redact(text)}` });
    }
    const stored = (data as { url?: unknown } | null)?.url;
    if (typeof stored !== 'string' || !/^https:\/\/\S+$/.test(stored)) {
      const keys = data && typeof data === 'object' ? Object.keys(data).join(', ') : typeof data;
      return failed({ reason: 'bad_answer', status: res.status, detail: `no https "url" field; answer has: ${keys}` });
    }
    return { ok: true, url: stored };
  } catch (e) {
    if (controller.signal.aborted) return failed({ reason: 'timeout', detail: `no answer within ${UPLOAD_TIMEOUT_MS / 1000} s` });
    const err = e as { message?: string; cause?: { code?: string; message?: string } };
    return failed({ reason: 'network', detail: redact([err.message, err.cause?.code, err.cause?.message].filter(Boolean).join(': ')) });
  } finally {
    clearTimeout(timer);
  }
}
