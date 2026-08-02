// The real store behind the webhook handler.
//
// Every query here runs as the service role, which bypasses row-level security
// on purpose — this is the one component allowed to change what an organization
// has paid for. It must therefore never be reachable from a browser, and the
// service key must never be shipped to one.
//
// Takes any client exposing query(sql, params) (node-postgres, or Supabase's
// pooler) so it can be pointed at a real database or a test one unchanged.

function createPostgresStore(client) {
  if (!client || typeof client.query !== 'function') {
    throw new Error('a client with .query(sql, params) is required');
  }

  return {
    async alreadyProcessed(eventId) {
      const r = await client.query(
        'select 1 from public.processed_stripe_events where event_id = $1', [eventId],
      );
      return (r.rows || []).length > 0;
    },

    async markProcessed(eventId, eventType, orgId) {
      // on conflict do nothing: two deliveries racing each other must not make
      // the second one fail, only make it a no-op.
      await client.query(
        `insert into public.processed_stripe_events(event_id, event_type, org_id)
         values ($1, $2, $3) on conflict (event_id) do nothing`,
        [eventId, eventType, orgId || null],
      );
    },

    async getOrgBillingEventAt(orgId) {
      const r = await client.query('select billing_event_at from public.orgs where id = $1', [orgId]);
      return r.rows && r.rows[0] ? r.rows[0].billing_event_at : null;
    },

    async applyPatch(orgId, patch, eventAtIso) {
      const cols = Object.keys(patch);
      if (!cols.length) return;
      // Column names come from our own code, never from the Stripe payload;
      // values are always parameterised.
      const sets = cols.map((c, i) => `${c} = $${i + 2}`);
      sets.push(`billing_event_at = $${cols.length + 2}`);
      const values = [orgId, ...cols.map((c) => patch[c]), eventAtIso];
      // The final guard against out-of-order delivery, at the database rather
      // than in the handler: even if two deliveries are processed at the same
      // moment, an older one cannot overwrite a newer one.
      await client.query(
        `update public.orgs set ${sets.join(', ')}
         where id = $1 and (billing_event_at is null or billing_event_at <= $${cols.length + 2})`,
        values,
      );
    },
  };
}

module.exports = { createPostgresStore };
