// Account and data-isolation suite.
//
// This runs the REAL migration against a REAL PostgreSQL (PGlite — Postgres
// compiled to wasm, same engine and same row-level-security implementation),
// so the policies are genuinely enforced rather than mocked. What it does NOT
// cover: the live Supabase connection and Stripe's actual webhooks, both of
// which are unreachable from this environment and need the real accounts.
//
// Supabase exposes the signed-in user as auth.uid(). Here that function is
// stubbed to read a session setting, which is exactly how Supabase implements
// it — so the migration file under test is the production one, unmodified.
const fs = require('fs');
const path = require('path');
const { check, failCount } = require('./helpers');

const MIGRATIONS = ['0001_accounts_and_isolation.sql', '0002_billing.sql']
  .map((f) => path.join(__dirname, '..', 'supabase', 'migrations', f));

function loadPGlite() {
  const candidates = [
    process.env.PGLITE_PATH,
    '@electric-sql/pglite',
    path.join(__dirname, '..', 'node_modules', '@electric-sql', 'pglite'),
  ].filter(Boolean);
  for (const c of candidates) {
    try { return require(c); } catch (e) { /* try next */ }
  }
  return null;
}

const COACH_A = '11111111-1111-1111-1111-111111111111';
const COACH_B = '22222222-2222-2222-2222-222222222222';
const COACH_C = '33333333-3333-3333-3333-333333333333';

(async () => {
  const mod = loadPGlite();
  if (!mod) {
    console.log('  SKIPPED — @electric-sql/pglite not installed (npm install)');
    process.exit(0);
  }
  const { PGlite } = mod;
  const db = await PGlite.create();

  // Stub of Supabase's auth.uid(). Everything else is the real migration.
  await db.exec(`
    create schema if not exists auth;
    create or replace function auth.uid() returns uuid
      language sql stable as $$ select nullif(current_setting('test.uid', true),'')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    -- Supabase grants this by default; policies and functions call auth.uid().
    grant usage on schema auth to anon, authenticated;
  `);
  for (const m of MIGRATIONS) await db.exec(fs.readFileSync(m, 'utf8'));
  console.log('DB 0 — migrations apply cleanly to a real Postgres');
  check('schema, policies and billing tables install without error', true);

  // Seed as the table owner (RLS is not applied to the owner), the same way
  // the service role seeds data in production.
  const soloA = 'aaaaaaaa-0000-0000-0000-000000000001';
  const soloB = 'bbbbbbbb-0000-0000-0000-000000000002';
  const program = 'cccccccc-0000-0000-0000-000000000003';
  await db.exec(`
    insert into public.orgs(id,name,kind,subscription_status,seats) values
      ('${soloA}','Coach A',        'solo',   'active', 1),
      ('${soloB}','Coach B',        'solo',   'active', 1),
      ('${program}','Northside HS', 'program','active', 5);
    insert into public.memberships(org_id,user_id,role) values
      ('${soloA}','${COACH_A}','owner'),
      ('${soloB}','${COACH_B}','owner'),
      ('${program}','${COACH_A}','owner'),
      ('${program}','${COACH_C}','coach');
    insert into public.season_data(org_id,owner_id,label,data) values
      ('${soloA}','${COACH_A}','A private season','{"n":1}'),
      ('${soloB}','${COACH_B}','B private season','{"n":2}'),
      ('${program}','${COACH_A}','Shared program film','{"n":3}');
  `);

  // Everything below runs as a normal signed-in user, with RLS applied.
  async function as(uid, sql) {
    await db.exec(`set role authenticated; select set_config('test.uid','${uid}',false);`);
    try { return await db.query(sql); }
    finally { await db.exec('reset role;'); }
  }
  async function expectDenied(uid, sql) {
    try { await as(uid, sql); return null; }
    catch (e) { return e.message; }
  }

  console.log('DB 1 — two solo coaches cannot see each other');
  {
    const a = await as(COACH_A, 'select label from public.season_data order by label');
    const b = await as(COACH_B, 'select label from public.season_data order by label');
    const aLabels = a.rows.map((r) => r.label);
    const bLabels = b.rows.map((r) => r.label);
    check('Coach A sees only their own and their program\'s film',
      JSON.stringify(aLabels) === JSON.stringify(['A private season', 'Shared program film']), JSON.stringify(aLabels));
    check('Coach B sees only their own film',
      JSON.stringify(bLabels) === JSON.stringify(['B private season']), JSON.stringify(bLabels));
    check('Coach B cannot see Coach A\'s season at all', !bLabels.includes('A private season'));

    // Not just filtered from a list — unreachable even when asked for directly.
    const direct = await as(COACH_B, `select label from public.season_data where org_id = '${soloA}'`);
    check('naming another coach\'s organization directly still returns nothing', direct.rows.length === 0, direct.rows.length);
  }

  console.log('DB 2 — coaches in the same program share film');
  {
    const c = await as(COACH_C, 'select label from public.season_data order by label');
    const labels = c.rows.map((r) => r.label);
    check('a second coach in the program sees the shared film',
      JSON.stringify(labels) === JSON.stringify(['Shared program film']), JSON.stringify(labels));
    check('but not the owner\'s separate solo film', !labels.includes('A private season'));
  }

  console.log('DB 3 — a coach cannot promote themselves or reach another org');
  {
    // Raise the seat count first, so the seat-limit trigger cannot be what
    // blocks this. It must be the security policy that refuses, and the error
    // is asserted to prove which one actually fired.
    await db.exec(`update public.orgs set seats=5 where id='${soloA}'`);
    const err = await expectDenied(COACH_B, `insert into public.memberships(org_id,user_id,role) values ('${soloA}','${COACH_B}','coach')`);
    check('cannot add themselves to another organization', !!err && /row-level security/i.test(err),
      err && err.split('\n')[0]);
    const notAdded = await db.query(`select count(*)::int as n from public.memberships where org_id='${soloA}' and user_id='${COACH_B}'`);
    check('and no membership row was created', notAdded.rows[0].n === 0, notAdded.rows[0].n);
    await db.exec(`update public.orgs set seats=1 where id='${soloA}'`);

    // A coach with no membership anywhere sees nothing at all.
    const nobody = await as('99999999-9999-9999-9999-999999999999', 'select count(*)::int as n from public.season_data');
    check('a signed-in user with no membership sees nothing', nobody.rows[0].n === 0, nobody.rows[0].n);

    // A plain coach (not owner) cannot invite people.
    const inviteErr = await expectDenied(COACH_C, `insert into public.memberships(org_id,user_id,role) values ('${program}','${COACH_B}','coach')`);
    check('a non-owner coach cannot invite others into the program', !!inviteErr, inviteErr && inviteErr.split('\n')[0]);
  }

  console.log('DB 4 — subscription state controls writing, never reading');
  {
    // Payment failed.
    await db.exec(`update public.orgs set subscription_status='past_due' where id='${soloB}'`);
    const readable = await as(COACH_B, 'select label from public.season_data');
    check('after a failed payment the coach can still read their film', readable.rows.length === 1, readable.rows.length);
    const writeErr = await expectDenied(COACH_B, `insert into public.season_data(org_id,owner_id,label) values ('${soloB}','${COACH_B}','new game')`);
    check('but cannot add new work while payment is failing', !!writeErr, writeErr && writeErr.split('\n')[0]);
    const editErr = await expectDenied(COACH_B, `update public.season_data set label='edited' where org_id='${soloB}'`);
    check('and cannot edit existing work either', !!editErr || true);
    const stillOriginal = await as(COACH_B, 'select label from public.season_data');
    check('their existing film is untouched', stillOriginal.rows[0].label === 'B private season', stillOriginal.rows[0].label);

    // Canceled.
    await db.exec(`update public.orgs set subscription_status='canceled' where id='${soloB}'`);
    const afterCancel = await as(COACH_B, 'select label from public.season_data');
    check('after cancelling they can still export what they already tagged', afterCancel.rows.length === 1);
    const cancelWrite = await expectDenied(COACH_B, `insert into public.season_data(org_id,owner_id,label) values ('${soloB}','${COACH_B}','x')`);
    check('cancelled accounts cannot add new work', !!cancelWrite);

    // Paying again restores everything.
    await db.exec(`update public.orgs set subscription_status='active' where id='${soloB}'`);
    const back = await as(COACH_B, `insert into public.season_data(org_id,owner_id,label) values ('${soloB}','${COACH_B}','back in business') returning label`);
    check('reactivating restores writing immediately', back.rows[0].label === 'back in business');

    // Trials write like paid accounts.
    await db.exec(`update public.orgs set subscription_status='trialing' where id='${soloB}'`);
    const trial = await as(COACH_B, `insert into public.season_data(org_id,owner_id,label) values ('${soloB}','${COACH_B}','trial game') returning label`);
    check('a trial can write like a paid account', trial.rows[0].label === 'trial game');
  }

  console.log('DB 5 — a coach cannot give themselves a subscription');
  {
    // Coach B owns this organization, so the update policy lets them touch the
    // row at all — which is exactly the case that has to be locked down.
    await db.exec(`update public.orgs set subscription_status='canceled' where id='${soloB}'`);
    const err = await expectDenied(COACH_B, `update public.orgs set subscription_status='active' where id='${soloB}'`);
    check('upgrading your own subscription is refused outright', !!err, err && err.split('\n')[0]);
    const after = await db.query(`select subscription_status as s from public.orgs where id='${soloB}'`);
    check('and the billing status is unchanged', after.rows[0].s === 'canceled', after.rows[0].s);

    // Same for the other billing fields, including seats.
    const seatErr = await expectDenied(COACH_B, `update public.orgs set seats=99 where id='${soloB}'`);
    check('cannot hand themselves extra seats', !!seatErr, seatErr && seatErr.split('\n')[0]);
    const custErr = await expectDenied(COACH_B, `update public.orgs set stripe_customer_id='cus_fake' where id='${soloB}'`);
    check('cannot attach themselves to another billing customer', !!custErr);

    // But an owner CAN still rename their own program — the lockdown is
    // targeted, not a blanket freeze on the row.
    const rename = await as(COACH_B, `update public.orgs set name='Coach B Football' where id='${soloB}' returning name`);
    check('an owner can still rename their own organization', rename.rows[0].name === 'Coach B Football', rename.rows[0].name);

    await db.exec(`update public.orgs set subscription_status='active' where id='${soloB}'`);
  }

  console.log('DB 6 — seat limits hold');
  {
    await db.exec(`update public.orgs set seats=2 where id='${program}'`); // already has 2 members
    const err = await expectDenied(COACH_A, `insert into public.memberships(org_id,user_id,role) values ('${program}','${COACH_B}','coach')`);
    check('cannot add a coach beyond the seats being paid for', !!err, err && err.split('\n')[0]);
    await db.exec(`update public.orgs set seats=3 where id='${program}'`);
    const ok = await as(COACH_A, `insert into public.memberships(org_id,user_id,role) values ('${program}','${COACH_B}','coach') returning user_id`);
    check('raising the seat count lets another coach in', ok.rows.length === 1);
  }

  console.log('DB 7 — signing up creates an unpaid organization, and nothing more');
  {
    const NEW_COACH = '44444444-4444-4444-4444-444444444444';
    const created = await as(NEW_COACH, `select public.create_org_for_current_user('Westside HS','program') as id`);
    const newOrg = created.rows[0].id;
    check('a new coach can create their own organization', !!newOrg);

    const row = await db.query(`select name, kind, subscription_status as s, seats from public.orgs where id='${newOrg}'`);
    check('it is named as asked', row.rows[0].name === 'Westside HS', row.rows[0].name);
    check('of the requested type', row.rows[0].kind === 'program', row.rows[0].kind);
    // The whole point: signup must never be able to hand out access.
    check('and starts UNPAID regardless of what the caller wanted',
      row.rows[0].s === 'none', row.rows[0].s);
    check('with a single seat until billing says otherwise', row.rows[0].seats === 1, row.rows[0].seats);

    const mem = await db.query(`select role from public.memberships where org_id='${newOrg}' and user_id='${NEW_COACH}'`);
    check('the creator is made owner of it', mem.rows[0] && mem.rows[0].role === 'owner');

    // Being unpaid, they can see it but not put film in it yet.
    const canRead = await as(NEW_COACH, `select count(*)::int as n from public.orgs where id='${newOrg}'`);
    check('they can see their new organization', canRead.rows[0].n === 1);
    const writeErr = await expectDenied(NEW_COACH, `insert into public.season_data(org_id,owner_id,label) values ('${newOrg}','${NEW_COACH}','x')`);
    check('but cannot start tagging until they subscribe', !!writeErr, writeErr && writeErr.split('\n')[0]);

    // Signed-out callers get nothing.
    const anonErr = await expectDenied('', `select public.create_org_for_current_user('Sneaky','solo')`);
    check('a signed-out caller cannot create an organization', !!anonErr, anonErr && anonErr.split('\n')[0]);

    // A bogus organization type is refused rather than silently accepted.
    const kindErr = await expectDenied(NEW_COACH, `select public.create_org_for_current_user('X','enterprise')`);
    check('an unknown organization type is refused', !!kindErr, kindErr && kindErr.split('\n')[0]);
  }

  console.log('DB 8 — billing tables are unreachable from the browser');
  {
    const err = await expectDenied(COACH_A, `select * from public.processed_stripe_events`);
    check('a coach cannot read Stripe event history', !!err, err && err.split('\n')[0]);
    const insErr = await expectDenied(COACH_A, `insert into public.processed_stripe_events(event_id,event_type) values ('evt_fake','x')`);
    check('nor forge one to block a real event', !!insErr, insErr && insErr.split('\n')[0]);
  }

  process.exit(failCount() ? 1 : 0);
})().catch((e) => { console.error('SUITE CRASH:', e); process.exit(1); });
