-- Customs cost of a shipment from the «Растаможка» grid, for shipments where it was not typed in:
-- direction РФ if the client is from Russia, else РК; same container size; ownership = the shipment's container type
-- (a grid row with empty ownership fits any); weight = net weight (weight_tons), the first row «до N т» at or above it.
-- security definer: staff get the amount without seeing the grid itself (the grid stays customs_access only).
create or replace function public.customs_estimates(ids uuid[])
returns table (id uuid, amount numeric)
language sql stable security definer set search_path = public as $$
  select s.id, g.amount
  from shipments s
  left join clients c on c.id = s.client_id
  cross join lateral (
    select g.amount from customs_grid g
    where g.direction = case when c.is_russia then 'РФ' else 'РК' end
      and g.container_size = s.container_size
      and (g.container_owner is null or g.container_owner = s.container_type)
      and g.weight_t >= s.weight_tons
    order by g.weight_t, (g.container_owner is null) -- the tightest weight; an exact ownership wins over «any»
    limit 1
  ) g
  where s.id = any(ids) and s.weight_tons > 0
    and (select public.get_user_role()) in ('admin', 'manager', 'accountant')
$$;
grant execute on function public.customs_estimates(uuid[]) to authenticated;
