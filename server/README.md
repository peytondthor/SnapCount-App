# Snap Count — accounts and billing

Stage 1 (accounts, organizations, data isolation) and Stage 2 (Stripe billing)
of turning Snap Count into a subscription product. The coaching tool itself is
untouched — this wraps around it.

## How it fits together

- `supabase/migrations/` — the database. Organizations (solo **or** program,
  same shape), memberships with owner/coach roles, film data, subscription
  state, seat limits.
- `server/billing/subscription-state.js` — decides what a Stripe event means.
  Pure; no network, no database.
- `server/billing/webhook.js` — verifies, de-duplicates, and applies events.
- `server/billing/postgres-store.js` — the database side of the above.
- `server/billing/checkout.js` — sends a coach to Stripe to subscribe, or to
  Stripe's billing page to change their card or cancel.

## Rules worth knowing before changing anything

**Isolation is enforced by the database, not the app.** A mistake in the
browser cannot expose another coach's film, because Postgres refuses the rows
first. Keep it that way — do not "helpfully" add a service-role query to work
around a policy.

**A failed payment stops writing, never reading.** A coach whose card failed,
or who cancelled, can still open and export everything they have; they just
cannot add to it. This lives in one place — the status list in `can_write()`
in migration 0001. Change it there.

**Only the webhook can grant access.** Billing columns are not granted to the
browser at all. Note the shape of that grant: it is a column-scoped `GRANT`,
not a table-level grant with the billing columns revoked afterwards. In
PostgreSQL a table-level privilege covers every column and a later
column-level revoke does not take it back — the revoke-after-grant version
silently left subscription status writable from the browser, which the tests
caught.

**Signing up cannot grant access.** `create_org_for_current_user()` takes no
subscription arguments; a new organization always starts unpaid.

## What you need to set up

Environment values (never in the repo, never shipped to a browser):

| Name | Where from | Notes |
| --- | --- | --- |
| `SUPABASE_URL` | Supabase project settings | safe in the browser |
| `SUPABASE_ANON_KEY` | Supabase project settings | safe in the browser |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase project settings | **server only** — bypasses all isolation |
| `STRIPE_SECRET_KEY` | Stripe dashboard | **server only** |
| `STRIPE_WEBHOOK_SECRET` | Stripe → the endpoint you create | **server only** |
| `STRIPE_PRICE_*` | Stripe → your products | one per plan you sell |

Then: point a Stripe webhook endpoint at your deployed handler and subscribe it
to `checkout.session.completed`, `customer.subscription.created`,
`customer.subscription.updated` and `customer.subscription.deleted`.

**The webhook needs the raw request body.** Most frameworks parse JSON before
your handler sees it, which breaks the signature and makes every event fail
verification. Do not "fix" that by skipping verification — without it, anyone
who finds the URL can grant themselves a subscription.

## Decisions still yours

Pricing, billing period, trial length, and what a "seat" costs are not encoded
anywhere yet — `trialDays` is a parameter, and prices are ids you supply.

## What is verified, and what is not

Verified against **real PostgreSQL 18.3** (PGlite, in-process) and Stripe's own
signature verification, which runs offline:

- Two coaches cannot see each other's film, including when asking for another
  organization by name.
- Coaches in the same program share film; a coach in one program sees nothing
  of another.
- Payment failure and cancellation stop writing and preserve reading; paying
  again restores writing.
- A coach cannot upgrade their own subscription, add seats, or join another
  organization.
- Forged, wrongly-signed, tampered and replayed webhook requests are all
  refused and grant nothing.
- Redelivered events are applied once; events arriving **out of order** cannot
  hand back access after a cancellation.
- Signing up creates an unpaid organization regardless of what the caller asks
  for.

**Not verified here, and needing your accounts:** the live Supabase connection,
real Stripe API calls (creating checkout and portal sessions), and real webhook
delivery. Both hosts are unreachable from the environment this was written in.
The logic around those calls is tested; the calls themselves are not.

## Outside what code can settle

Terms of Service and a Privacy Policy; whatever student-privacy obligations
apply where you sell, since coaches tag film of minors and schools often
require a signed agreement; and sales tax on subscriptions (Stripe Tax can
collect it, but registering is on you).
