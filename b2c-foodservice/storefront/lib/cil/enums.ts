// X0: proxy-safe and client-safe (types only).
import type { BrandSlug } from '@/lib/brands';

const FROM_CIL: Record<string, BrandSlug> = { malvacoffee: 'malva-coffee', malvadrinks: 'malva-drinks' };

export function brandFromCil(v: string | null | undefined): BrandSlug | undefined {
  return v ? FROM_CIL[v] : undefined;
}

export function brandToCil(b: BrandSlug): 'malvacoffee' | 'malvadrinks' {
  return b === 'malva-drinks' ? 'malvadrinks' : 'malvacoffee';
}

export function fulfilmentFromCil(v: string | null | undefined): 'delivery' | 'collect' | 'subscribe' | undefined {
  const k = v?.toLowerCase();
  return k === 'delivery' || k === 'collect' || k === 'subscribe' ? k : undefined;
}
