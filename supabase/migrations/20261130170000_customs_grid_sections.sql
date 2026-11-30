-- Customs grid as the director keeps it on paper: per direction (РК / РФ / РК → РФ) and container size,
-- a weight (or weight range) and the calculation «4300 + 500 + 600»; the total is the sum of the parts.
-- Separate list of add-ons (container +450, Альтынколь 400, ...).
alter table public.customs_grid
  add column if not exists direction text not null default 'РК',
  add column if not exists container_size smallint,
  add column if not exists weight_from numeric,
  add column if not exists parts numeric[],
  add column if not exists note text;
alter table public.customs_grid alter column weight_t drop not null;
alter table public.customs_grid drop constraint if exists customs_grid_weight_t_check;
alter table public.customs_grid add constraint customs_grid_weight_t_check check (weight_t is null or weight_t > 0);

create table if not exists public.customs_extras (
  id uuid primary key default gen_random_uuid(),
  label text not null,
  amount numeric,
  currency text not null default 'USD',
  created_at timestamptz not null default now()
);
alter table public.customs_extras enable row level security;
create policy "customs extras: listed people only" on public.customs_extras for all to authenticated
  using (public.can_see_customs()) with check (public.can_see_customs());
