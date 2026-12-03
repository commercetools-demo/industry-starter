import 'server-only';

/** Domain codes of the auth workstream (Q-J-13). D's `ErrorCode` stays closed; these never carry commercetools text. */
export type DomainErrorCode =
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'password_policy'
  | 'registration_failed'
  | 'invalid_request'
  | 'not_found'
  | 'token_invalid'
  // Workstream H: add-to-bag outcomes the product page explains (Q-H-15).
  | 'not_available_for_collection'
  | 'collect_not_available_in_market'
  | 'unknown_store'
  | 'unknown_policy'
  | 'price_unavailable'
  // Workstream M: one review per product and customer.
  | 'already_reviewed'
  // Workstream I: cart changes the bag page explains.
  | 'line_not_found'
  | 'quantity_exceeds_stock'
  | 'store_required'
  | 'subscribe_line_not_switchable'
  | 'code_not_applied'
  // Workstream K: checkout and orders.
  | 'cart_not_found'
  | 'cart_empty'
  | 'totals_changed'
  | 'checkout_not_ready'
  | 'order_exists'
  | 'sign_in_required'
  | 'checkout_blocked'
  | 'collect_out_of_stock'
  | 'collect_not_available'
  | 'order_not_found'
  // Workstream L: account area.
  | 'return_window_closed'
  | 'not_returnable'
  | 'address_needs_confirmation'
  | 'current_password_invalid'
  | 'list_full'
  | 'list_empty'
  // Workstream N: subscription changes the account explains.
  | 'invalid_state'
  | 'subscription_unavailable'
  | 'version_conflict'
  | 'unsupported_media_type'
  // Workstream R: the In-store badge photo (D-063).
  | 'badge_required'
  | 'badge_upload_unavailable'
  | 'badge_upload_failed'
  | 'badge_image_invalid'
  // Workstream T: adopting the assistant's cart as the bag.
  | 'assistant_cart_unusable'
  | 'assistant_session_expired'
  // Workstream V: preset bundles (D6).
  | 'bundle_requires_preset'
  | 'bundle_preset_unavailable'
  | 'bundle_line_locked'
  | 'bundle_not_subscribable'
  // Ready-made coffee: a chosen modifier or pod flavor ran out.
  | 'drink_option_unavailable';

const DOMAIN_MESSAGES: Record<DomainErrorCode, string> = {
  invalid_credentials: 'Email or password is incorrect',
  too_many_attempts: 'Too many attempts. Please try again later',
  password_policy: 'The password does not meet the requirements',
  registration_failed: 'We could not create the account with these details',
  invalid_request: 'The request could not be understood',
  not_found: 'Not found',
  token_invalid: 'This link is no longer valid',
  not_available_for_collection: 'This item is not available for collection at that store',
  collect_not_available_in_market: 'Collection is not available in this market',
  unknown_store: 'That store is not available',
  unknown_policy: 'That delivery interval is not available',
  price_unavailable: 'No price is available for this item',
  already_reviewed: 'You have already reviewed this product',
  line_not_found: 'That item is not in your bag',
  quantity_exceeds_stock: 'That quantity is not available',
  store_required: 'Choose a store to collect from',
  subscribe_line_not_switchable: 'A subscription cannot be switched between collection and delivery',
  code_not_applied: 'That code could not be applied',
  cart_not_found: 'There is no bag to check out',
  cart_empty: 'Your bag is empty',
  totals_changed: 'The totals changed. Please review your bag',
  checkout_not_ready: 'Checkout is not ready yet',
  order_exists: 'This order was already placed',
  sign_in_required: 'Sign in to check out with this bag',
  checkout_blocked: 'Review your bag before checking out',
  collect_out_of_stock: 'An item is not in stock at the collection store',
  collect_not_available: 'Collection is not available in this market',
  order_not_found: 'Order not found',
  return_window_closed: 'The return window for this order has closed',
  not_returnable: 'This order cannot be returned',
  address_needs_confirmation: 'Please check this address',
  current_password_invalid: 'The current password is incorrect',
  list_full: 'Your saved items list is full',
  list_empty: 'You have no saved items',
  invalid_state: 'That change is not possible for this subscription right now',
  subscription_unavailable: 'That delivery interval is not available',
  version_conflict: 'This subscription changed while you were working. Please try again',
  unsupported_media_type: 'The request must be JSON',
  badge_required: 'Take a photo of your badge first',
  badge_upload_unavailable: 'Badge photos cannot be uploaded right now',
  badge_upload_failed: 'The badge photo could not be uploaded',
  badge_image_invalid: 'The badge photo must be a JPEG, PNG or WebP image of at most 5 MB',
  assistant_cart_unusable: 'The assistant cart cannot be moved to your bag',
  assistant_session_expired: 'The assistant conversation has ended',
  bundle_requires_preset: 'Choose a preset to add this bundle',
  bundle_preset_unavailable: 'That bundle is not available right now',
  bundle_line_locked: 'Change the whole bundle, not one of its items',
  bundle_not_subscribable: 'A bundle cannot be subscribed to',
  drink_option_unavailable: 'The selected flavor option or milk is not available anymore',
};

/** Same envelope as D: `{ error: { code, message, ...extra } }`. Extras are plain data (rule ids, retryAfterSeconds). */
export function domainError(
  code: DomainErrorCode,
  status: number,
  extra: Record<string, unknown> = {},
): Response {
  return Response.json({ error: { code, message: DOMAIN_MESSAGES[code], ...extra } }, { status });
}
