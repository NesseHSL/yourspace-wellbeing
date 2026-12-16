// purchase-access.js — the one rule for whether a purchases row gives access.
// Needs is_active, expires_at and stripe_payment_id in the row.
//
// Subscriptions get 2 extra days after the billing date, because Stripe takes
// an hour or more to collect a renewal and access would otherwise lapse while
// it does. Cancelled subscriptions don't benefit: the Stripe webhook sets
// is_active to false when they end. One-off programmes end on their date.
const SUBSCRIPTION_GRACE_DAYS = 2;

function hasLiveAccess(purchase, now = new Date()) {
  if (!purchase.is_active) return false;
  if (!purchase.expires_at) return true;
  const accessEnds = new Date(purchase.expires_at);
  if (purchase.stripe_payment_id?.startsWith('sub_')) {
    accessEnds.setDate(accessEnds.getDate() + SUBSCRIPTION_GRACE_DAYS);
  }
  return accessEnds > now;
}
