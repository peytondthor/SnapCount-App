// A local stand-in for Supabase, used by the browser tests.
//
// Only the HTTP layer is faked. Behind it sits a REAL PostgreSQL (PGlite) with
// the REAL migrations applied, so every request runs through the actual
// row-level security policies. When a test shows that one coach cannot see
// another's film, that is Postgres refusing it — not this file pretending.
//
// Tokens here are opaque strings mapped to user ids, which is enough for the
// app (it only stores and replays them). Supabase issues real JWTs; nothing in
// the app parses them, so the difference does not affect what is under test.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MIGRATIONS = ['0001_accounts_and_isolation.sql', '0002_billing.sql', '0003_app_api.sql']
  .map((f) => path.join(__dirname, '..', 'supabase', 'migrations', f));

async function createFakeSupabase() {
  let PGlite;
  try { ({ PGlite } = require('@electric-sql/pglite')); }
  catch (e) { throw new Error('@electric-sql/pglite is required for the fake Supabase'); }

  const db = await PGlite.create();
  await db.exec(`
    create schema if not exists auth;
    create or replace function auth.uid() returns uuid
      language sql stable as $$ select nullif(current_setting('request.uid', true),'')::uuid $$;
    create role anon nologin;
    create role authenticated nologin;
    -- Supabase grants this by default; policies and functions call auth.uid().
    grant usage on schema auth to anon, authenticated;
  `);
  for (const m of MIGRATIONS) await db.exec(fs.readFileSync(m, 'utf8'));

  const users = new Map();    // email -> {id, password}
  const tokens = new Map();   // access token -> user id
  const refresh = new Map();  // refresh token -> user id
  let failNextSave = false;   // lets a test simulate the server refusing

  const issue = (uid) => {
    const a = 'at_' + crypto.randomBytes(12).toString('hex');
    const r = 'rt_' + crypto.randomBytes(12).toString('hex');
    tokens.set(a, uid); refresh.set(r, uid);
    return { access_token: a, refresh_token: r, token_type: 'bearer', expires_in: 3600 };
  };

  // Runs a statement as a signed-in user, with RLS applied — the same way
  // Supabase runs a request for an authenticated caller.
  async function asUser(uid, sql, params) {
    await db.exec(`set role authenticated; select set_config('request.uid','${uid}',false);`);
    try { return await db.query(sql, params); }
    finally { await db.exec('reset role;'); }
  }

  const send = (res, code, obj) => {
    res.writeHead(code, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,POST,PATCH,OPTIONS',
    });
    res.end(JSON.stringify(obj));
  };

  const server = http.createServer((req, res) => {
    if (req.method === 'OPTIONS') { send(res, 204, {}); return; }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      const url = new URL(req.url, 'http://localhost');
      let payload = {};
      try { payload = body ? JSON.parse(body) : {}; } catch (e) { /* leave empty */ }
      const auth = req.headers.authorization || '';
      const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
      const uid = token ? tokens.get(token) : null;

      try {
        // ---- auth ------------------------------------------------------
        if (url.pathname === '/auth/v1/signup') {
          const email = String(payload.email || '').toLowerCase().trim();
          if (!email || !payload.password) return send(res, 400, { msg: 'Email and password are required' });
          if (String(payload.password).length < 8) return send(res, 422, { msg: 'Password should be at least 8 characters' });
          if (users.has(email)) return send(res, 422, { msg: 'User already registered' });
          const id = crypto.randomUUID();
          users.set(email, { id, password: payload.password });
          return send(res, 200, Object.assign(issue(id), { user: { id, email } }));
        }

        if (url.pathname === '/auth/v1/token') {
          const grant = url.searchParams.get('grant_type');
          if (grant === 'refresh_token') {
            const ruid = refresh.get(payload.refresh_token);
            if (!ruid) return send(res, 401, { msg: 'Invalid refresh token' });
            const email = [...users.entries()].find(([, u]) => u.id === ruid)[0];
            return send(res, 200, Object.assign(issue(ruid), { user: { id: ruid, email } }));
          }
          const email = String(payload.email || '').toLowerCase().trim();
          const u = users.get(email);
          if (!u || u.password !== payload.password) {
            // Same answer either way, so the endpoint cannot be used to find
            // out which email addresses exist.
            return send(res, 400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
          }
          return send(res, 200, Object.assign(issue(u.id), { user: { id: u.id, email } }));
        }

        if (url.pathname === '/auth/v1/logout') {
          if (token) tokens.delete(token);
          return send(res, 204, {});
        }

        if (url.pathname === '/auth/v1/recover') {
          // Always succeeds, whether or not the address exists.
          return send(res, 200, {});
        }

        if (url.pathname === '/auth/v1/user') {
          if (!uid) return send(res, 401, { msg: 'invalid token' });
          const email = [...users.entries()].find(([, u]) => u.id === uid);
          return send(res, 200, { id: uid, email: email && email[0] });
        }

        // ---- data ------------------------------------------------------
        if (url.pathname.startsWith('/rest/v1/rpc/')) {
          if (!uid) return send(res, 401, { message: 'JWT expired or missing' });
          const fn = url.pathname.slice('/rest/v1/rpc/'.length);

          if (fn === 'create_org_for_current_user') {
            const r = await asUser(uid, 'select public.create_org_for_current_user($1,$2) as id',
              [payload.p_name || 'My Team', payload.p_kind || 'solo']);
            return send(res, 200, r.rows[0].id);
          }
          if (fn === 'sc_load') {
            const r = await asUser(uid, 'select public.sc_load() as v');
            return send(res, 200, r.rows[0].v);
          }
          if (fn === 'sc_save') {
            if (failNextSave) return send(res, 500, { message: 'simulated server failure' });
            const r = await asUser(uid, 'select public.sc_save($1::jsonb) as v', [JSON.stringify(payload.p_data)]);
            return send(res, 200, r.rows[0].v);
          }
          return send(res, 404, { message: 'unknown function ' + fn });
        }

        return send(res, 404, { message: 'not found' });
      } catch (err) {
        // Postgres refusing something (a policy, a raise) surfaces the way
        // PostgREST surfaces it, so the app's error handling is exercised.
        return send(res, 403, { message: String(err && err.message || err) });
      }
    });
  });

  return {
    server,
    db,
    listen: (port) => new Promise((r) => server.listen(port, '127.0.0.1', r)),
    close: () => server.close(),
    // Test controls
    setFailNextSave: (v) => { failNextSave = v; },
    // Direct database access for arranging test conditions (acts as the
    // service role would).
    exec: (sql) => db.exec(sql),
    query: (sql, params) => db.query(sql, params),
    userIdFor: (email) => (users.get(String(email).toLowerCase()) || {}).id,
  };
}

module.exports = { createFakeSupabase };
