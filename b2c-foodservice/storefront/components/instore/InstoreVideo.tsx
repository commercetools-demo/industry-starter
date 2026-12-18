'use client';

import { useEffect, useState } from 'react';

/**
 * The commercetools video on the In-store thank-you page (owner 2026-12-18), from YouTube's privacy-enhanced host (no cookies until
 * it plays). Autoplay: browsers start a video by themselves only when it is muted, so it starts muted and the shopper can unmute it.
 */
export const INSTORE_VIDEO_ID = 'kY7HWpvp5-g';
export const INSTORE_VIDEO_SRC = `https://www.youtube-nocookie.com/embed/${INSTORE_VIDEO_ID}?autoplay=1&mute=1&playsinline=1&rel=0`;

/**
 * The player is added only after the page has mounted and laid out: YouTube sizes its video from the frame when it loads, and a
 * frame that loaded before the page's styles settled kept a small video in its top-left corner.
 */
export default function InstoreVideo({ title }: { title: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);
  return (
    <div className="relative aspect-video w-full overflow-hidden rounded-card bg-ink" data-testid="instore-video-box">
      {ready ? (
        <iframe
          src={INSTORE_VIDEO_SRC}
          title={title}
          width="100%"
          height="100%"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
          referrerPolicy="strict-origin-when-cross-origin"
          className="absolute inset-0 block h-full w-full border-0"
          data-testid="instore-video"
        />
      ) : null}
    </div>
  );
}
