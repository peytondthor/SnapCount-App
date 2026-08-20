// Translates what Stripe says into what Snap Count stores.
//
// Deliberately pure: no network, no database, no Stripe client. Given an event
// it returns either null (ignore this) or the exact fields to write. That makes
// the rules that decide whether a coach can keep working testable on their own,
// which matters because getting them wrong either locks out a paying customer
// or gives away the product.

// Stripe's subscription statuses do not map one-to-one onto ours.
//   unpaid            — Stripe gave up retrying; still recoverable by paying.
//   incomplete_expired— the very first payment never succeeded; dead.
//   paused            — collection paused; treated as not-currently-paying.
const STATUS_MAP = {
  trialing: 'trialing',
  active: 'active',
  past_due: 'past_due',
  unpaid: 'past_due',
  canceled: 'canceled',
  incomplete: 'incomplete',
  incomplete_expired: 'canceled',
  paused: 'past_due',
};

// Events that tell us something about what an organization is entitled to.
// Anything else Stripe sends is acknowledged and ignored — Stripe sends a great
// many event types and reacting to unknown ones is how surprises happen.
const HANDLED = new Set([
  'checkout.session.completed',
  'customer.subscription.created',
  'customer.subscription.updated',
  'customer.subscription.deleted',
  'invoice.payment_failed',
  'invoice.payment_succeeded',
]);

function mapStatus(stripeStatus) {
  return STATUS_MAP[stripeStatus] || 'incomplete';
}

function seatsFrom(subscription) {
  const items = (subscription && subscription.items && subscription.items.data) || [];
  let total = 0;
  for (const item of items) total += item.quantity == null ? 1 : item.quantity;
  // A subscription with no quantity information still means one coach.
  return total > 0 ? total : 1;
}

function periodEnd(subscription) {
  const s = subscription && subscription.current_period_end;
  return s ? new Date(s * 1000).toISOString() : null;
}

// The organization an event belongs to. Set as metadata when the checkout
// session is created; carried onto the subscription so later events keep it.
function orgIdFrom(object) {
  if (!object) return null;
  if (object.metadata && object.metadata.org_id) return object.metadata.org_id;
  if (object.subscription_details && object.subscription_details.metadata
      && object.subscription_details.metadata.org_id) {
    return object.subscription_details.metadata.org_id;
  }
  return null;
}

/**
 * Decide what an event means.
 * @returns {null | {orgId, patch, reason}} null when the event should be ignored.
 */
function planFromEvent(event) {
  if (!event || !event.type || !HANDLED.has(event.type)) return null;
  const object = event.data && event.data.object;
  if (!object) return null;

  if (event.type === 'checkout.session.completed') {
    // The session itself carries no subscription status; the subscription
    // events that follow do. All we take from here is the linkage, so that a
    // later subscription event can find its organization.
    const orgId = orgIdFrom(object);
    if (!orgId || !object.subscription) return null;
    return {
      orgId,
      reason: 'checkout completed — linking subscription',
      patch: {
        stripe_customer_id: object.customer || null,
        stripe_subscription_id: typeof object.subscription === 'string'
          ? object.subscription : object.subscription.id,
      },
    };
  }

  if (event.type === 'invoice.payment_failed' || event.type === 'invoice.payment_succeeded') {
    // Invoices are a weaker signal than the subscription itself: a failed
    // invoice may still be inside the retry window, and Stripe will send a
    // subscription.updated with the authoritative status. Only use invoices to
    // notice a customer we have never linked, and otherwise let the
    // subscription events decide.
    return null;
  }

  const orgId = orgIdFrom(object);
  if (!orgId) return null;

  if (event.type === 'customer.subscription.deleted') {
    return {
      orgId,
      reason: 'subscription ended',
      patch: {
        subscription_status: 'canceled',
        current_period_end: periodEnd(object),
      },
    };
  }

  // created / updated
  return {
    orgId,
    reason: 'subscription ' + (object.status || 'updated'),
    patch: {
      subscription_status: mapStatus(object.status),
      current_period_end: periodEnd(object),
      seats: seatsFrom(object),
      stripe_customer_id: object.customer || null,
      stripe_subscription_id: object.id || null,
    },
  };
}

module.exports = { planFromEvent, mapStatus, seatsFrom, HANDLED, STATUS_MAP };
