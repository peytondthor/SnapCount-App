-- The two calls the app itself makes.
--
-- Deliberately narrow: the browser never queries tables directly, so it never
-- has to know the schema, and there is no query it can construct that the
-- policies have not already been reasoned about. Both run as the CALLER
-- (security invoker), so row-level security applies exactly as it would to a
-- direct query — these are a smaller surface, not a way around the rules.

-- Everything the app needs on startup, in one round trip.
create or replace function public.sc_load()
returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  o record;
  d jsonb;
begin
  -- RLS narrows this to organizations the caller belongs to. A coach in more
  -- than one (their own, plus a program) gets the oldest deterministically,
  -- so refreshing never silently swaps which season they are looking at.
  select * into o from public.orgs order by created_at asc, id asc limit 1;
  if o.id is null then
    return jsonb_build_object('org', null, 'data', null);
  end if;

  select sd.data into d from public.season_data sd
    where sd.org_id = o.id order by sd.updated_at desc limit 1;

  return jsonb_build_object(
    'org', jsonb_build_object(
      'id', o.id,
      'name', o.name,
      'kind', o.kind,
      'status', o.subscription_status,
      'seats', o.seats,
      -- Computed here rather than inferred in the browser, so the app and the
      -- database can never disagree about whether work will actually save.
      'canWrite', public.can_write(o.id),
      'periodEnd', o.current_period_end
    ),
    'data', d
  );
end;
$$;

-- Save the coach's season. Raises if the subscription does not permit writing;
-- the app turns that into a plain message rather than losing the work silently.
create or replace function public.sc_save(p_data jsonb)
returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare
  o record;
  existing uuid;
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not signed in' using errcode = 'insufficient_privilege';
  end if;
  select * into o from public.orgs order by created_at asc, id asc limit 1;
  if o.id is null then
    raise exception 'no team found for this account' using errcode = 'no_data_found';
  end if;

  select sd.id into existing from public.season_data sd
    where sd.org_id = o.id order by sd.updated_at desc limit 1;

  if existing is null then
    -- Blocked by policy when the subscription does not allow writing.
    insert into public.season_data(org_id, owner_id, label, data)
      values (o.id, uid, 'season', p_data);
  else
    update public.season_data
      set data = p_data, updated_at = now()
      where id = existing;
    if not found then
      -- The row exists but the policy refused the update — same meaning as an
      -- insert being refused, and it must not pass for success.
      raise exception 'saving is not allowed for this subscription'
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return jsonb_build_object('ok', true, 'org_id', o.id);
end;
$$;

grant execute on function public.sc_load() to authenticated;
grant execute on function public.sc_save(jsonb) to authenticated;
