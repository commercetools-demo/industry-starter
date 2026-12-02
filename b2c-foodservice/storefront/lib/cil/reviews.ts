import 'server-only';
import { CilProductReviewsDocument, type MalvaReviewSort } from '@/lib/cil/__generated__/graphql';
import { withCatalogToken } from '@/lib/cil/catalog-session';
import { CilError } from '@/lib/cil/errors';
import { cilQuery } from '@/lib/cil/graphql';
import type { listProductReviews } from '@/lib/ct/reviews';
import { REVIEW_PAGE_SIZE } from '@/lib/reviews/validate';
import type { ReviewSort } from '@/lib/types';

type Page = Awaited<ReturnType<typeof listProductReviews>>;

const SORT: Record<ReviewSort, MalvaReviewSort> = { newest: 'NEWEST', highest: 'HIGHEST', lowest: 'LOWEST' };
const MARKET = { locale: 'en-US', currency: 'USD', country: 'US' };

/** X7-02: one public page of reviews, shaped like `listProductReviews` so the route's arithmetic and mapper stay as they are. */
export async function listProductReviewsViaCil(args: { productId: string; sort: ReviewSort; page: number }): Promise<Page> {
  const data = await withCatalogToken('all', MARKET, (token) =>
    cilQuery(CilProductReviewsDocument, { productId: args.productId, offset: args.page * REVIEW_PAGE_SIZE, limit: REVIEW_PAGE_SIZE, sort: SORT[args.sort] }, { token }),
  );
  try {
    return { results: data.productReviews.reviews.map((r) => JSON.parse(r.json) as Page['results'][number]), total: data.productReviews.total };
  } catch {
    throw new CilError('graphql');
  }
}
