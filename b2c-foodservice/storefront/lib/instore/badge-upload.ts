import 'server-only';

export const UPLOAD_TIMEOUT_MS = 15_000;
export const BADGE_MAX_BYTES = 5 * 1024 * 1024;
export const BADGE_TYPES: readonly string[] = ['image/jpeg', 'image/png', 'image/webp'];

/** True when the badge upload service is configured (`BADGE_UPLOAD_URL`). */
export function badgeUploadConfigured(): boolean {
  return Boolean(process.env.BADGE_UPLOAD_URL);
}

/**
 * Uploads a badge photo to the owner's storage service (GCP) and returns the stored image's URL, or null on any failure (unset URL,
 * error status, timeout, a body without an https `url`). This is the one place that knows the service's contract, so the real API
 * replaces only this function. Provisional contract (Q-R-10): `POST BADGE_UPLOAD_URL` with multipart/form-data field `file`,
 * optional `Authorization: Bearer BADGE_UPLOAD_TOKEN`, answer 2xx JSON `{ "url": "https://..." }`.
 * Never logs the image or the URL: a badge is personal data.
 */
export async function uploadBadgeImage(file: Blob, filename: string): Promise<string | null> {
  const url = process.env.BADGE_UPLOAD_URL;
  if (!url) return null;
  const token = process.env.BADGE_UPLOAD_TOKEN;
  const body = new FormData();
  body.append('file', file, filename);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPLOAD_TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body,
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(JSON.stringify({ event: 'instore_badge_upload_failed', status: res.status }));
      return null;
    }
    const data: unknown = await res.json().catch(() => null);
    const stored = (data as { url?: unknown } | null)?.url;
    if (typeof stored !== 'string' || !/^https:\/\/\S+$/.test(stored)) {
      console.warn(JSON.stringify({ event: 'instore_badge_upload_bad_answer' }));
      return null;
    }
    return stored;
  } catch {
    console.warn(JSON.stringify({ event: 'instore_badge_upload_failed', status: 0 }));
    return null;
  } finally {
    clearTimeout(timer);
  }
}
