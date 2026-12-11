-- Managers no longer see customs prices: neither the grid's estimate nor the price fixed at release.
create or replace function public.customs_estimates(ids uuid[])
 returns table(id uuid, amount numeric)
 language sql stable security definer set search_path to 'public'
as $function$
  select e.id, e.amount from (
    select s.id, coalesce((select c.amount from customs_charges c where c.shipment_id = s.id), customs_price(s)) amount
    from shipments s where s.id = any(ids)
  ) e
  where e.amount is not null and (select public.get_user_role()) in ('admin','accountant') $function$;

alter policy "customs charges: staff read" on public.customs_charges
  using ((select get_user_role()) = any (array['admin'::user_role, 'accountant'::user_role]) or can_see_customs());
