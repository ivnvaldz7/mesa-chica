revoke all privileges on table public.households, public.household_members, public.household_state from anon;
revoke all privileges on table public.households, public.household_members, public.household_state from authenticated;
grant select on public.households, public.household_members, public.household_state to authenticated;
