-- The customs price of a container is fixed once it is released: editing the grid afterwards must not change old debt.
-- customs_charges keeps that price. It is written only by triggers:
--   * a shipment is released, or its weight / size / type / city / client changes while released → priced from the grid as it is now;
--   * release date removed → the charge is removed;
--   * the grid changes → only released containers that have no charge yet get one (a new grid row prices the «нет в сетке» ones).
-- A separate table, not a shipments column: clients can read their own shipments, and our customs cost is not for them.
create table public.customs_charges (
  shipment_id uuid primary key references public.shipments(id) on delete cascade,
  amount numeric not null,
  fixed_at timestamptz not null default now()
);
alter table public.customs_charges enable row level security;
create policy "customs charges: staff read" on public.customs_charges for select to authenticated
  using ((select public.get_user_role()) in ('admin', 'manager', 'accountant') or public.can_see_customs());

-- Grid price of a shipment right now: direction, size, ownership kind, the first row «до N т» at or above the net weight.
create or replace function public.customs_price(s public.shipments) returns numeric
language sql stable security definer set search_path = public as $$
  select g.amount from customs_grid g
  where s.weight_tons > 0
    and g.direction = customs_direction(s.destination_city, (select c.is_russia from clients c where c.id = s.client_id))
    and g.container_size = s.container_size
    and (g.container_owner is null or g.container_owner = customs_owner(s.container_type)) and g.weight_t >= s.weight_tons
  order by g.weight_t, (g.container_owner is null) limit 1
$$;
revoke all on function public.customs_price(public.shipments) from public, anon, authenticated;

create or replace function public.fix_customs_charge() returns trigger
language plpgsql security definer set search_path = public as $$
declare p numeric;
begin
  if new.release_date is null then
    delete from customs_charges where shipment_id = new.id;
    return new;
  end if;
  if tg_op = 'UPDATE' and old.release_date is not null
     and (new.weight_tons, new.container_size, new.container_type, new.destination_city, new.client_id)
         is not distinct from (old.weight_tons, old.container_size, old.container_type, old.destination_city, old.client_id) then
    return new;
  end if;
  p := customs_price(new);
  if p is null then
    delete from customs_charges where shipment_id = new.id;
  else
    insert into customs_charges (shipment_id, amount) values (new.id, p)
    on conflict (shipment_id) do update set amount = excluded.amount, fixed_at = now();
  end if;
  return new;
end $$;
revoke all on function public.fix_customs_charge() from public, anon, authenticated;

create trigger shipments_fix_customs_charge
after insert or update of release_date, weight_tons, container_size, container_type, destination_city, client_id on public.shipments
for each row execute function public.fix_customs_charge();

-- Released containers without a charge that the grid can price now.
create or replace function public.fill_customs_charges() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into customs_charges (shipment_id, amount)
  select s.id, customs_price(s) from shipments s
  where s.release_date is not null and s.weight_tons > 0 and customs_price(s) is not null
    and not exists (select 1 from customs_charges c where c.shipment_id = s.id);
  return null;
end $$;
revoke all on function public.fill_customs_charges() from public, anon, authenticated;

create trigger customs_grid_fill_charges
after insert or update on public.customs_grid
for each statement execute function public.fill_customs_charges();

-- Already released: fixed at today's grid.
insert into public.customs_charges (shipment_id, amount)
select s.id, public.customs_price(s) from public.shipments s
where s.release_date is not null and s.weight_tons > 0 and public.customs_price(s) is not null;

-- Estimates: the fixed price where there is one, else the grid as it is now (not released yet).
create or replace function public.customs_estimates(ids uuid[]) returns table (id uuid, amount numeric)
language sql stable security definer set search_path = public as $$
  select e.id, e.amount from (
    select s.id, coalesce((select c.amount from customs_charges c where c.shipment_id = s.id), customs_price(s)) amount
    from shipments s where s.id = any(ids)
  ) e
  where e.amount is not null and (select public.get_user_role()) in ('admin','manager','accountant') $$;
