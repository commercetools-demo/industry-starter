/**
 * Shrinks a camera photo before upload (D-063): a phone photo is several MB, and the upload route takes at most 5 MB. The longest
 * side becomes at most `max` px, re-encoded as JPEG. Browser only. Falls back to the original file when the browser cannot decode
 * it (the server still checks type and size).
 */
export async function shrinkBadgePhoto(file: Blob, max = 1600, quality = 0.85): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    return blob ?? file;
  } catch {
    return file;
  }
}
