// Stripe webhook handling.
//
// This is the only thing in the whole system that can grant access, so it is
// written defensively:
//
//   1. Every request is signature-verified against the webhook secret before
//      anything is read from it. Without that, anyone who finds the URL can
//      POST "this org is paid" and help themselves to the product. Verification
//      is done by Stripe's own SDK, which also enforces a timestamp tolerance
//      so a captured request cannot be replayed later.
//   2. Event ids are recorded and refused a second time. Stripe retries, and
//      will happily deliver the same event twice.
//   3. Events older than the last one applied to an organization are ignored.
//      Stripe does NOT guarantee ordering, so a late "created" arriving after a
//      "cancelled" would otherwise hand back access nobody is paying for.
//
// The store is injected so all of this can be tested without a database.
const { planFromEvent } = require('./subscription-state');

class BillingStore {
  /* eslint-disable no-unused-vars */
  async alreadyProcessed(eventId) { throw new Error('not implemented'); }
  async markProcessed(eventId, eventType, orgId) { throw new Error('not implemented'); }
  async getOrgBillingEventAt(orgId) { throw new Error('not implemented'); }
  async applyPatch(orgId, patch, eventAtIso) { throw new Error('not implemented'); }
  /* eslint-enable no-unused-vars */
}

/**
 * @param {object} deps
 * @param {object} deps.stripe        a Stripe client (only .webhooks is used)
 * @param {string} deps.webhookSecret the endpoint's signing secret
 * @param {BillingStore} deps.store
 */
function createWebhookHandler({ stripe, webhookSecret, store, log }) {
  if (!stripe || !webhookSecret || !store) throw new Error('stripe, webhookSecret and store are required');
  const note = log || (() => {});

  /**
   * @param {string|Buffer} rawBody the EXACT bytes received. Parsing the body
   *   before this point breaks the signature — a very common way to end up
   *   with an endpoint that rejects everything, or worse, one that skips
   *   verification to "fix" it.
   * @param {string} signatureHeader value of the Stripe-Signature header
   */
  async function handle(rawBody, signatureHeader) {
    let event;
    try {
      event = stripe.webhooks.constructEvent(rawBody, signatureHeader, webhookSecret);
    } catch (err) {
      // Deliberately terse: never echo back why verification failed.
      return { status: 400, body: 'invalid signature', applied: false };
    }

    // Redelivery of something already handled.
    if (await store.alreadyProcessed(event.id)) {
      note('duplicate event ignored', event.id);
      return { status: 200, body: 'duplicate', applied: false, duplicate: true };
    }

    const plan = planFromEvent(event);
    if (!plan) {
      // Acknowledge, so Stripe stops retrying something we will never act on.
      await store.markProcessed(event.id, event.type, null);
      return { status: 200, body: 'ignored', applied: false };
    }

    const eventAtIso = new Date((event.created || 0) * 1000).toISOString();
    const lastAt = await store.getOrgBillingEventAt(plan.orgId);
    if (lastAt && new Date(eventAtIso) < new Date(lastAt)) {
      note('stale event ignored', event.id, eventAtIso, '<', lastAt);
      await store.markProcessed(event.id, event.type, plan.orgId);
      return { status: 200, body: 'stale', applied: false, stale: true };
    }

    await store.applyPatch(plan.orgId, plan.patch, eventAtIso);
    await store.markProcessed(event.id, event.type, plan.orgId);
    note('applied', event.type, plan.orgId, plan.reason);
    return { status: 200, body: 'ok', applied: true, orgId: plan.orgId, patch: plan.patch };
  }

  return { handle };
}

module.exports = { createWebhookHandler, BillingStore };
