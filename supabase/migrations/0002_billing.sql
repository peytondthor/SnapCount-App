-- Snap Count — billing support tables.
--
-- Stripe is the source of truth for what someone has paid for. These tables
-- exist only so the app can answer "is this organization allowed to write?"
-- without calling Stripe on every request, and so repeated or out-of-order
-- webhook deliveries cannot corrupt that answer.

-- Stripe retries webhooks, and can deliver the same event more than once. Every
-- event id we have already applied is recorded here, so a redelivery is a
-- no-op instead of, say, re-applying a cancellation over a fresh signup.
create table if not exists public.processed_stripe_events (
  event_id     text primary key,
  event_type   text not null,
  org_id       uuid references public.orgs(id) on delete set null,
  processed_at timestamptz not null default now()
);

-- Stripe does NOT guarantee delivery order. Without this, a "subscription
-- created" event that arrives late can overwrite a later "cancelled", leaving
-- someone with access they no longer pay for (or vice versa). Every write
-- records the Stripe timestamp it came from, and older events are ignored.
alter table public.orgs
  add column if not exists billing_event_at timestamptz;

-- Nothing here is reachable from the browser at all: no grants, no policies.
-- Only the webhook, connecting as the service role, touches these.
alter table public.processed_stripe_events enable row level security;

-- Signup needs to create an organization and its first membership atomically,
-- and a coach cannot be allowed to do that themselves (they would be able to
-- mint organizations at will). This runs as the definer, is the only way in,
-- and deliberately takes no subscription arguments — a new organization always
-- starts unpaid, whatever the caller says.
create or replace function public.create_org_for_current_user(p_name text, p_kind text default 'solo')
returns uuid language plpgsql security definer set search_path = public as $$
declare
  new_id uuid;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;
  if p_kind not in ('solo','program') then
    raise exception 'unknown organization type: %', p_kind using errcode = 'check_violation';
  end if;
  insert into public.orgs(name, kind) values (coalesce(nullif(trim(p_name),''), 'My Team'), p_kind)
    returning id into new_id;
  insert into public.memberships(org_id, user_id, role) values (new_id, uid, 'owner');
  return new_id;
end;
$$;

grant execute on function public.create_org_for_current_user(text, text) to authenticated;
