-- Snap Count — accounts, organizations, and data isolation.
--
-- Everything belongs to an organization, including a solo coach (who is just
-- an organization of one). Doing it this way from the start means turning a
-- solo coach into a program later is only adding members — no data migration,
-- no second code path.
--
-- Isolation is enforced HERE, by the database, not by the app. A mistake in
-- the app cannot expose another coach's film, because Postgres refuses the
-- rows before the app ever sees them.

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table if not exists public.orgs (
  id                     uuid primary key default gen_random_uuid(),
  name                   text not null,
  -- 'solo'    = one coach, their own film
  -- 'program' = a school/program, several coaches sharing film
  kind                   text not null default 'solo'
                           check (kind in ('solo', 'program')),
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  -- Mirrors Stripe. 'none' = never subscribed (e.g. still in signup).
  subscription_status    text not null default 'none'
                           check (subscription_status in
                             ('none','trialing','active','past_due','canceled','incomplete')),
  current_period_end     timestamptz,
  -- How many coaches this organization is paying for.
  seats                  integer not null default 1 check (seats >= 1),
  created_at             timestamptz not null default now()
);

create table if not exists public.memberships (
  org_id     uuid not null references public.orgs(id) on delete cascade,
  user_id    uuid not null,
  -- 'owner' can invite/remove coaches and manage billing; 'coach' cannot.
  role       text not null default 'coach' check (role in ('owner','coach')),
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index if not exists memberships_user_idx on public.memberships(user_id);

-- One row per saved season/workspace blob — the same shape the app already
-- keeps in the browser today, so the coaching tool itself needs no redesign.
create table if not exists public.season_data (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.orgs(id) on delete cascade,
  owner_id   uuid not null,
  label      text,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists season_data_org_idx on public.season_data(org_id);

-- ---------------------------------------------------------------------------
-- Helpers
--
-- Both are SECURITY DEFINER on purpose. The policies below query memberships,
-- and memberships is itself protected by a policy that queries memberships —
-- which recurses forever unless the lookup runs with RLS bypassed. This is the
-- standard way around it; the functions are deliberately tiny and read-only so
-- there is nothing else for the elevated rights to do.
-- ---------------------------------------------------------------------------

create or replace function public.is_member(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid()
  );
$$;

-- Writing requires a live subscription; reading does not. A coach whose card
-- failed can still open and export everything they have — they just cannot add
-- to it until billing is sorted. Locking people out of their own film over a
-- failed payment is both hostile and legally awkward.
-- Change the status list here to change that policy.
create or replace function public.can_write(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    join public.orgs o on o.id = m.org_id
    where m.org_id = p_org
      and m.user_id = auth.uid()
      and o.subscription_status in ('trialing','active')
  );
$$;

create or replace function public.is_owner(p_org uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = p_org and m.user_id = auth.uid() and m.role = 'owner'
  );
$$;

-- ---------------------------------------------------------------------------
-- Seat limit
-- ---------------------------------------------------------------------------

create or replace function public.enforce_seat_limit()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  used integer;
  allowed integer;
begin
  select count(*) into used from public.memberships where org_id = new.org_id;
  select seats into allowed from public.orgs where id = new.org_id;
  if used >= allowed then
    raise exception 'seat limit reached for this organization (% of %)', used, allowed
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

drop trigger if exists memberships_seat_limit on public.memberships;
create trigger memberships_seat_limit
  before insert on public.memberships
  for each row execute function public.enforce_seat_limit();

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.orgs        enable row level security;
alter table public.memberships enable row level security;
alter table public.season_data enable row level security;

-- Deny by default: with RLS on and no matching policy, nothing is visible.

drop policy if exists orgs_select on public.orgs;
create policy orgs_select on public.orgs
  for select using (public.is_member(id));

drop policy if exists orgs_update on public.orgs;
create policy orgs_update on public.orgs
  for update using (public.is_owner(id)) with check (public.is_owner(id));

drop policy if exists memberships_select on public.memberships;
create policy memberships_select on public.memberships
  for select using (public.is_member(org_id));

drop policy if exists memberships_insert on public.memberships;
create policy memberships_insert on public.memberships
  for insert with check (public.is_owner(org_id));

drop policy if exists memberships_delete on public.memberships;
create policy memberships_delete on public.memberships
  for delete using (public.is_owner(org_id));

drop policy if exists season_select on public.season_data;
create policy season_select on public.season_data
  for select using (public.is_member(org_id));

drop policy if exists season_insert on public.season_data;
create policy season_insert on public.season_data
  for insert with check (public.can_write(org_id));

drop policy if exists season_update on public.season_data;
create policy season_update on public.season_data
  for update using (public.can_write(org_id)) with check (public.can_write(org_id));

drop policy if exists season_delete on public.season_data;
create policy season_delete on public.season_data
  for delete using (public.can_write(org_id));

-- ---------------------------------------------------------------------------
-- Grants
--
-- Grants say what a role may attempt; the policies above decide which rows it
-- actually gets. Both are needed. Supabase would add most of these implicitly,
-- but spelling them out keeps this migration self-contained and reviewable —
-- and means it can be tested against a plain Postgres.
-- ---------------------------------------------------------------------------

grant usage on schema public to anon, authenticated;
-- Signed-out visitors get nothing at all.

-- Billing columns are written only by the Stripe webhook, which connects as the
-- service role and bypasses all of this. A coach must not be able to promote
-- their own subscription from the browser.
--
-- Note carefully: this is a column-scoped GRANT, not a table-level grant with
-- the billing columns revoked afterwards. In PostgreSQL a table-level UPDATE
-- privilege covers every column, and a later column-level REVOKE does not take
-- it back — so the revoke-after-grant version silently left subscription_status
-- writable from the browser. Granting only the columns a coach may change is
-- what actually holds.
grant select on public.orgs to authenticated;
grant update (name) on public.orgs to authenticated;
-- Organizations are created and removed server-side (at signup and
-- cancellation), so no insert/delete is granted here and no policy allows it.

grant select, insert, delete on public.memberships to authenticated;
grant select, insert, update, delete on public.season_data to authenticated;
