// Starting and managing a subscription.
//
// Both of these hand the coach off to a page Stripe hosts, which is the whole
// point: card details are entered on Stripe's page, never ours. That keeps card
// data entirely out of this system and out of scope for most of what PCI
// compliance would otherwise demand.
//
// NOTE ON VERIFICATION: unlike the webhook, these call Stripe's API over the
// network and cannot be exercised in the build environment used to write them.
// The logic around them (what metadata is attached, what is refused) is
// testable and tested; the calls themselves need real keys.

/**
 * Send a coach to Stripe to start paying.
 *
 * The organization id is attached as metadata in two places on purpose: on the
 * session (so checkout.session.completed can be linked back) and on the
 * subscription itself (so every later subscription event still knows which
 * organization it belongs to, long after the session is gone). Without the
 * second one, renewals and cancellations arrive with nothing to match them to.
 */
async function createCheckoutSession(stripe, {
  orgId, priceId, quantity = 1, customerId, customerEmail, successUrl, cancelUrl, trialDays,
}) {
  if (!orgId) throw new Error('orgId is required');
  if (!priceId) throw new Error('priceId is required');
  if (!successUrl || !cancelUrl) throw new Error('successUrl and cancelUrl are required');

  const params = {
    mode: 'subscription',
    line_items: [{ price: priceId, quantity }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    client_reference_id: orgId,
    metadata: { org_id: orgId },
    subscription_data: { metadata: { org_id: orgId } },
    // Let Stripe collect and remit where required rather than guessing at it.
    automatic_tax: { enabled: true },
  };
  // Reuse an existing customer so a coach who resubscribes keeps one billing
  // history instead of accumulating duplicates.
  if (customerId) params.customer = customerId;
  else if (customerEmail) params.customer_email = customerEmail;

  if (trialDays != null) {
    const days = Number(trialDays);
    if (!Number.isInteger(days) || days < 1) throw new Error('trialDays must be a positive whole number of days');
    params.subscription_data.trial_period_days = days;
  }

  return stripe.checkout.sessions.create(params);
}

/**
 * Send a coach to Stripe's own billing page to change their card, see invoices,
 * or cancel. Building those screens ourselves would mean handling more sensitive
 * data for no benefit.
 */
async function createPortalSession(stripe, { customerId, returnUrl }) {
  if (!customerId) throw new Error('this organization has no billing customer yet');
  if (!returnUrl) throw new Error('returnUrl is required');
  return stripe.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl });
}

module.exports = { createCheckoutSession, createPortalSession };
