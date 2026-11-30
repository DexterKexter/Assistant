-- Customs clearance grid (Финансы → Растаможка): «up to N tonnes → amount». Seen and edited only by the people
-- whose email is in customs_access (the director; Алтынай once she has an account). Not by role: admins don't get it automatically.
create table if not exists public.customs_access (email text primary key);
alter table public.customs_access enable row level security; -- no policies: read only through can_see_customs()
-- Emails are added directly in the database (not kept in the repo): insert into public.customs_access (email) values ('…');

create or replace function public.can_see_customs() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.customs_access where lower(email) = lower(auth.jwt() ->> 'email'))
$$;
grant execute on function public.can_see_customs() to authenticated;

create table if not exists public.customs_grid (
  id uuid primary key default gen_random_uuid(),
  weight_t numeric not null check (weight_t > 0),
  amount numeric not null check (amount >= 0),
  currency text not null default 'KZT',
  created_at timestamptz not null default now()
);
alter table public.customs_grid enable row level security;
create policy "customs grid: listed people only" on public.customs_grid for all to authenticated
  using (public.can_see_customs()) with check (public.can_see_customs());
