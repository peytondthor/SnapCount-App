// Billing suite.
//
// The webhook is the only thing in the system that can hand out access, so it
// gets attacked here as well as exercised: forged signatures, replayed
// requests, duplicated deliveries and out-of-order deliveries.
//
// Signature verification uses Stripe's real SDK, which does it entirely
// offline — so that part is genuinely verified. What is NOT verified here:
// calls to Stripe's API (creating checkout and portal sessions), because
// api.stripe.com is unreachable from this environment. Those need real keys.
const path = require('path');
const { check, failCount } = require('./helpers');
const { createWebhookHandler } = require('../server/billing/webhook');
const { planFromEvent } = require('../server/billing/subscription-state');

function loadStripe() {
  try { return require('stripe'); } catch (e) { return null; }
}

const ORG = 'aaaaaaaa-0000-0000-0000-000000000001';
const OTHER_ORG = 'bbbbbbbb-0000-0000-0000-000000000002';
const SECRET = 'whsec_test_secret';

// Minimal stand-in for the database, so webhook behaviour can be tested
// without one. The real store talks to Postgres as the service role.
function makeStore() {
  const processed = new Set();
  const orgs = {
    [ORG]: { subscription_status: 'none', seats: 1, billing_event_at: null },
    [OTHER_ORG]: { subscription_status: 'none', seats: 1, billing_event_at: null },
  };
  return {
    orgs,
    processed,
    async alreadyProcessed(id) { return processed.has(id); },
    async markProcessed(id) { processed.add(id); },
    async getOrgBillingEventAt(orgId) { return orgs[orgId] ? orgs[orgId].billing_event_at : null; },
    async applyPatch(orgId, patch, at) {
      orgs[orgId] = Object.assign({}, orgs[orgId], patch, { billing_event_at: at });
    },
  };
}

function subEvent({ id, type, status, orgId = ORG, created, seats = 1, subId = 'sub_1', periodEnd = 1893456000 }) {
  return {
    id,
    type,
    created,
    data: {
      object: {
        id: subId,
        object: 'subscription',
        status,
        customer: 'cus_1',
        current_period_end: periodEnd,
        metadata: { org_id: orgId },
        items: { data: [{ quantity: seats }] },
      },
    },
  };
}

(async () => {
  const Stripe = loadStripe();
  if (!Stripe) {
    console.log('  SKIPPED — stripe package not installed (npm install)');
    process.exit(0);
  }
  const stripe = new Stripe('sk_test_dummy', { apiVersion: '2024-06-20' });
  const sign = (payload, opts) => stripe.webhooks.generateTestHeaderString(
    Object.assign({ payload, secret: SECRET }, opts || {}));

  console.log('BILL 1 — a forged or tampered request is refused');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });

    const evt = subEvent({ id: 'evt_forge', type: 'customer.subscription.updated', status: 'active', created: 1000 });
    const body = JSON.stringify(evt);

    // No signature at all — the naive "just parse the JSON" mistake.
    const none = await wh.handle(body, '');
    check('unsigned request is rejected', none.status === 400 && none.applied === false, none.status);

    // Signed with the wrong secret (someone who found the URL).
    const wrong = await wh.handle(body, stripe.webhooks.generateTestHeaderString({ payload: body, secret: 'whsec_not_ours' }));
    check('request signed with the wrong secret is rejected', wrong.status === 400 && !wrong.applied);

    // Correctly signed, then the body swapped for a more generous one.
    const good = sign(body);
    const swapped = JSON.stringify(subEvent({ id: 'evt_forge', type: 'customer.subscription.updated', status: 'active', orgId: OTHER_ORG, created: 1000 }));
    const tampered = await wh.handle(swapped, good);
    check('valid signature reused on a modified body is rejected', tampered.status === 400 && !tampered.applied);

    check('nothing was granted by any rejected request',
      store.orgs[ORG].subscription_status === 'none' && store.orgs[OTHER_ORG].subscription_status === 'none');
  }

  console.log('BILL 2 — a captured request cannot be replayed later');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
    const evt = subEvent({ id: 'evt_replay', type: 'customer.subscription.updated', status: 'active', created: 1000 });
    const body = JSON.stringify(evt);
    // Signed with a timestamp well outside Stripe's tolerance.
    const oldHeader = sign(body, { timestamp: Math.floor(Date.now() / 1000) - 60 * 60 });
    const res = await wh.handle(body, oldHeader);
    check('an old captured request is rejected', res.status === 400 && !res.applied, res.status);
    check('and grants nothing', store.orgs[ORG].subscription_status === 'none');
  }

  console.log('BILL 3 — a real subscription grants access');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
    const evt = subEvent({ id: 'evt_1', type: 'customer.subscription.created', status: 'active', created: 1000, seats: 3 });
    const body = JSON.stringify(evt);
    const res = await wh.handle(body, sign(body));
    check('a properly signed subscription is applied', res.applied === true && res.orgId === ORG);
    check('status becomes active', store.orgs[ORG].subscription_status === 'active', store.orgs[ORG].subscription_status);
    check('seats come from the subscription quantity', store.orgs[ORG].seats === 3, store.orgs[ORG].seats);
    check('the paid-through date is recorded', !!store.orgs[ORG].current_period_end);
    check('only the intended organization changed', store.orgs[OTHER_ORG].subscription_status === 'none');
  }

  console.log('BILL 4 — a redelivered event is not applied twice');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
    const evt = subEvent({ id: 'evt_dup', type: 'customer.subscription.created', status: 'active', created: 1000 });
    const body = JSON.stringify(evt);
    const first = await wh.handle(body, sign(body));
    const second = await wh.handle(body, sign(body));
    check('the first delivery is applied', first.applied === true);
    check('the redelivery is recognised as a duplicate', second.duplicate === true && second.applied === false);
    check('Stripe still gets a success, so it stops retrying', second.status === 200);
  }

  console.log('BILL 5 — payment failure, cancellation, and recovery');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
    const send = async (e) => { const b = JSON.stringify(e); return wh.handle(b, sign(b)); };

    await send(subEvent({ id: 'e1', type: 'customer.subscription.created', status: 'active', created: 1000 }));
    check('starts active', store.orgs[ORG].subscription_status === 'active');

    await send(subEvent({ id: 'e2', type: 'customer.subscription.updated', status: 'past_due', created: 2000 }));
    check('a failed payment moves them to past_due', store.orgs[ORG].subscription_status === 'past_due', store.orgs[ORG].subscription_status);

    // Stripe gives up retrying.
    await send(subEvent({ id: 'e3', type: 'customer.subscription.updated', status: 'unpaid', created: 3000 }));
    check('"unpaid" is treated as past_due, not as cancelled', store.orgs[ORG].subscription_status === 'past_due', store.orgs[ORG].subscription_status);

    await send(subEvent({ id: 'e4', type: 'customer.subscription.deleted', status: 'canceled', created: 4000 }));
    check('cancellation is recorded', store.orgs[ORG].subscription_status === 'canceled', store.orgs[ORG].subscription_status);

    await send(subEvent({ id: 'e5', type: 'customer.subscription.created', status: 'trialing', created: 5000 }));
    check('signing up again works and a trial counts', store.orgs[ORG].subscription_status === 'trialing', store.orgs[ORG].subscription_status);
  }

  console.log('BILL 6 — events arriving out of order cannot restore access');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
    const send = async (e) => { const b = JSON.stringify(e); return wh.handle(b, sign(b)); };

    // Stripe does not guarantee ordering. The cancellation arrives first, then
    // an older "active" turns up late — the dangerous case.
    await send(subEvent({ id: 'o1', type: 'customer.subscription.deleted', status: 'canceled', created: 9000 }));
    check('cancellation applied', store.orgs[ORG].subscription_status === 'canceled');

    const late = await send(subEvent({ id: 'o2', type: 'customer.subscription.updated', status: 'active', created: 8000 }));
    check('the late older event is ignored', late.stale === true && late.applied === false);
    check('access is NOT handed back by a stale event',
      store.orgs[ORG].subscription_status === 'canceled', store.orgs[ORG].subscription_status);
    check('Stripe still gets a success for the stale event', late.status === 200);

    // A genuinely newer event still works.
    const newer = await send(subEvent({ id: 'o3', type: 'customer.subscription.created', status: 'active', created: 9500 }));
    check('a genuinely newer event is still applied', newer.applied === true && store.orgs[ORG].subscription_status === 'active');
  }

  console.log('BILL 7 — events we do not act on are acknowledged, not acted on');
  {
    const store = makeStore();
    const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
    const evt = { id: 'evt_noise', type: 'customer.discount.created', created: 1000, data: { object: { metadata: { org_id: ORG } } } };
    const body = JSON.stringify(evt);
    const res = await wh.handle(body, sign(body));
    check('an unrelated event is acknowledged', res.status === 200 && res.applied === false);
    check('and changes nothing', store.orgs[ORG].subscription_status === 'none');

    // An event with no organization on it must not be guessed at.
    const orphan = subEvent({ id: 'evt_orphan', type: 'customer.subscription.updated', status: 'active', created: 1000 });
    delete orphan.data.object.metadata;
    const ob = JSON.stringify(orphan);
    const ores = await wh.handle(ob, sign(ob));
    check('an event with no organization attached is not applied to anyone', ores.applied === false);
    check('and still changes nothing', store.orgs[ORG].subscription_status === 'none');
  }

  console.log('BILL 8 — status mapping is deliberate, not accidental');
  {
    const cases = [
      ['trialing', 'trialing'], ['active', 'active'], ['past_due', 'past_due'],
      ['unpaid', 'past_due'], ['canceled', 'canceled'], ['incomplete', 'incomplete'],
      ['incomplete_expired', 'canceled'], ['paused', 'past_due'],
    ];
    let ok = true; const seen = [];
    for (const [from, to] of cases) {
      const plan = planFromEvent(subEvent({ id: 'm', type: 'customer.subscription.updated', status: from, created: 1 }));
      seen.push(from + '->' + (plan && plan.patch.subscription_status));
      if (!plan || plan.patch.subscription_status !== to) ok = false;
    }
    check('every Stripe status maps to a defined state', ok, seen.join(' '));

    // An unfamiliar future status must not accidentally read as paid.
    const unknown = planFromEvent(subEvent({ id: 'm2', type: 'customer.subscription.updated', status: 'some_new_status', created: 1 }));
    check('an unknown status never grants access',
      unknown && unknown.patch.subscription_status !== 'active' && unknown.patch.subscription_status !== 'trialing',
      unknown && unknown.patch.subscription_status);
  }

  console.log('BILL 9 — the whole path against a real database');
  {
    // Real signature verification + the real SQL store + real Postgres, so the
    // queries in postgres-store.js are actually executed rather than assumed.
    let PGlite = null;
    try { ({ PGlite } = require('@electric-sql/pglite')); } catch (e) { /* skip below */ }
    if (!PGlite) {
      console.log('  SKIPPED — @electric-sql/pglite not installed');
    } else {
      const fs = require('fs');
      const db = await PGlite.create();
      await db.exec(`
        create schema if not exists auth;
        create or replace function auth.uid() returns uuid
          language sql stable as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
        create role anon nologin; create role authenticated nologin;
        grant usage on schema auth to anon, authenticated;
      `);
      for (const f of ['0001_accounts_and_isolation.sql', '0002_billing.sql']) {
        await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', f), 'utf8'));
      }
      await db.exec(`insert into public.orgs(id,name,kind) values ('${ORG}','Test Program','program');`);

      const { createPostgresStore } = require('../server/billing/postgres-store');
      const store = createPostgresStore({ query: (sql, params) => db.query(sql, params) });
      const wh = createWebhookHandler({ stripe, webhookSecret: SECRET, store });
      const send = async (e) => { const b = JSON.stringify(e); return wh.handle(b, sign(b)); };
      const statusOf = async () => (await db.query(`select subscription_status as s, seats from public.orgs where id='${ORG}'`)).rows[0];

      const before = await statusOf();
      check('starts unpaid in the database', before.s === 'none', before.s);

      await send(subEvent({ id: 'db_1', type: 'customer.subscription.created', status: 'active', created: 1000, seats: 4 }));
      const active = await statusOf();
      check('a real subscription is written to the database', active.s === 'active', active.s);
      check('and the seat count with it', active.seats === 4, active.seats);

      // Duplicate delivery against the real dedupe table.
      const dup = await send(subEvent({ id: 'db_1', type: 'customer.subscription.created', status: 'active', created: 1000, seats: 4 }));
      check('a redelivery is caught by the database, not just memory', dup.duplicate === true);

      // Out-of-order against the real ordering guard.
      await send(subEvent({ id: 'db_2', type: 'customer.subscription.deleted', status: 'canceled', created: 5000 }));
      check('cancellation lands', (await statusOf()).s === 'canceled');
      const stale = await send(subEvent({ id: 'db_3', type: 'customer.subscription.updated', status: 'active', created: 4000 }));
      check('an older event arriving late is refused', stale.stale === true);
      check('and the database still says cancelled', (await statusOf()).s === 'canceled');

      // The event log records what happened, for support and disputes.
      const logged = await db.query('select count(*)::int as n from public.processed_stripe_events');
      check('every event is recorded, including ignored ones', logged.rows[0].n >= 3, logged.rows[0].n);
    }
  }

  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
