create extension if not exists pgcrypto;

create table if not exists public.households (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 60),
  invite_code text not null unique default upper(encode(extensions.gen_random_bytes(5), 'hex')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now()
);

create table if not exists public.household_members (
  household_id uuid not null references public.households(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  member_name text not null,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (household_id, user_id),
  unique (user_id)
);

create table if not exists public.household_state (
  household_id uuid primary key references public.households(id) on delete cascade,
  revision bigint not null default 0,
  state jsonb not null,
  updated_at timestamptz not null default now()
);

create or replace function public.is_household_member(p_household_id uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.household_members m
    where m.household_id = p_household_id and m.user_id = auth.uid()
  );
$$;

alter table public.households enable row level security;
alter table public.household_members enable row level security;
alter table public.household_state enable row level security;

create policy "Members can view their household" on public.households
  for select to authenticated using (public.is_household_member(id));
create policy "Household members can see the roster" on public.household_members
  for select to authenticated using (public.is_household_member(household_id));
create policy "Members can read shared household data" on public.household_state
  for select to authenticated using (public.is_household_member(household_id));
revoke insert, update, delete on public.households, public.household_members, public.household_state from anon, authenticated;
grant select on public.households, public.household_members, public.household_state to authenticated;

create or replace function public.my_household()
returns jsonb
language sql stable security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', h.id,
    'name', h.name,
    'invite_code', h.invite_code,
    'role', m.role,
    'member_name', m.member_name,
    'member_count', (select count(*) from public.household_members c where c.household_id = h.id)
  )
  from public.household_members m
  join public.households h on h.id = m.household_id
  where m.user_id = auth.uid()
  limit 1;
$$;

create or replace function public.create_household(p_name text, p_state jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid;
  v_name text := coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() ->> 'email', 'Integrante');
  v_state jsonb;
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '28000'; end if;
  if exists (select 1 from public.household_members where user_id = v_user_id) then
    raise exception 'user already belongs to a household' using errcode = '23505';
  end if;
  if jsonb_typeof(p_state) <> 'object' or p_state ->> 'version' <> '1'
    or jsonb_typeof(p_state -> 'accounts') <> 'array' then
    raise exception 'invalid household state' using errcode = '22023';
  end if;
  v_state := jsonb_set(p_state, '{householdName}', to_jsonb(trim(p_name)), true);
  v_state := jsonb_set(v_state, '{activeMember}', to_jsonb(v_name), true);
  insert into public.households(name, created_by) values (trim(p_name), v_user_id) returning id into v_household_id;
  insert into public.household_members(household_id, user_id, member_name, role)
    values (v_household_id, v_user_id, v_name, 'owner');
  insert into public.household_state(household_id, state) values (v_household_id, v_state);
  return public.my_household();
end;
$$;

create or replace function public.join_household(p_invite_code text)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_household_id uuid;
  v_name text := coalesce(auth.jwt() -> 'user_metadata' ->> 'full_name', auth.jwt() ->> 'email', 'Integrante');
begin
  if v_user_id is null then raise exception 'authentication required' using errcode = '28000'; end if;
  if exists (select 1 from public.household_members where user_id = v_user_id) then
    raise exception 'user already belongs to a household' using errcode = '23505';
  end if;
  select id into v_household_id from public.households where invite_code = upper(trim(p_invite_code)) for update;
  if v_household_id is null then raise exception 'invalid invite code' using errcode = '22023'; end if;
  if (select count(*) from public.household_members where household_id = v_household_id) >= 5 then
    raise exception 'household is full' using errcode = '54000';
  end if;
  insert into public.household_members(household_id, user_id, member_name) values (v_household_id, v_user_id, v_name);
  return public.my_household();
end;
$$;

create or replace function public.save_household_state(p_household_id uuid, p_expected_revision bigint, p_state jsonb)
returns bigint
language plpgsql security definer
set search_path = ''
as $$
declare v_revision bigint;
begin
  if auth.uid() is null or not public.is_household_member(p_household_id) then
    raise exception 'household access denied' using errcode = '42501';
  end if;
  update public.household_state
    set state = p_state, revision = revision + 1, updated_at = now()
    where household_id = p_household_id and revision = p_expected_revision
    returning revision into v_revision;
  if v_revision is null then raise exception 'state changed on another device; refresh and retry' using errcode = '40001'; end if;
  return v_revision;
end;
$$;

revoke execute on function public.is_household_member(uuid) from public, anon;
revoke execute on function public.my_household() from public, anon;
revoke execute on function public.create_household(text, jsonb) from public, anon;
revoke execute on function public.join_household(text) from public, anon;
revoke execute on function public.save_household_state(uuid, bigint, jsonb) from public, anon;
grant execute on function public.is_household_member(uuid) to authenticated;
grant execute on function public.my_household() to authenticated;
grant execute on function public.create_household(text, jsonb) to authenticated;
grant execute on function public.join_household(text) to authenticated;
grant execute on function public.save_household_state(uuid, bigint, jsonb) to authenticated;

do $$ begin
  alter publication supabase_realtime add table public.household_state;
exception when duplicate_object or undefined_object then null;
end $$;
