import { handle } from '@/lib/api';
import { domainError } from '@/lib/api-domain';
import { isInstore } from '@/lib/app-mode';
import { setCartBadgeImage } from '@/lib/ct/instore-badge';
import { BADGE_MAX_BYTES, BADGE_TYPES, badgeUploadConfigured, uploadBadgeImage } from '@/lib/instore/badge-upload';
import { getSession } from '@/lib/session';

export const dynamic = 'force-dynamic';

const EXTENSIONS: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

/**
 * POST /api/instore/badge, body: the photo itself (`Content-Type: image/jpeg | image/png | image/webp`, at most 5 MB) -> 200 { ok: true }
 * (D-063). The In-store companion's badge photo: uploaded to the owner's storage service, and its URL written into the session bag's
 * `badgeImageUrl`. The order placed from the bag then carries it. The URL is never returned to the browser and never read from a
 * request. A raw image body, not multipart: the request guard refuses form body types on every route (an HTML form cannot send
 * `image/jpeg` cross-site). The website has no such route (404).
 * Errors: 404 cart_not_found, 422 badge_image_invalid, 503 badge_upload_unavailable, 502 badge_upload_failed (outside production
 * with `debug: { reason, status, detail }`; always in the server log as `instore_badge_upload_failed`).
 */
export const POST = handle('/api/instore/badge', async (req) => {
  if (!isInstore()) return domainError('not_found', 404);
  const session = await getSession();
  if (!session.cartId) return domainError('cart_not_found', 404);
  if (!badgeUploadConfigured()) return domainError('badge_upload_unavailable', 503);
  const type = (req.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!BADGE_TYPES.includes(type)) return domainError('badge_image_invalid', 422);
  if (Number(req.headers.get('content-length') ?? 0) > BADGE_MAX_BYTES) return domainError('badge_image_invalid', 422);
  const bytes = await req.arrayBuffer().catch(() => null);
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > BADGE_MAX_BYTES) return domainError('badge_image_invalid', 422);
  const upload = await uploadBadgeImage(new Blob([bytes], { type }), `badge-${session.cartId}.${EXTENSIONS[type] ?? 'jpg'}`);
  if (!upload.ok) {
    // Outside production the answer says why (reason, the service's status and the start of its answer), so a developer sees it in
    // the browser; production keeps the plain message and the details stay in the server log.
    const { reason, status, detail } = upload;
    const debug = process.env.NODE_ENV === 'production' ? {} : { debug: { reason, ...(status ? { status } : {}), ...(detail ? { detail } : {}) } };
    return domainError('badge_upload_failed', 502, debug);
  }
  const result = await setCartBadgeImage(session.cartId, upload.url);
  if (result === 'no_cart') return domainError('cart_not_found', 404);
  if (result === 'no_field') return domainError('badge_upload_unavailable', 503);
  return Response.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
});
