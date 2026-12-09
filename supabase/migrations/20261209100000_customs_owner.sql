-- The customs grid knows two kinds of container: «Собственный» and «Арендованный». A shipment's container type
-- (Выкупной, Возвратный, ...) is folded into one of them before the grid row is picked.
-- Выкупной = bought, so ours; Возвратный, Sinorail and Малшы are rented. An unknown or empty type has no grid kind:
-- only a grid row with empty ownership fits it.
create or replace function public.customs_owner(container_type text) returns text
language sql immutable as $$
  select case trim(container_type)
    when 'Собственный' then 'Собственный' when 'Выкупной' then 'Собственный'
    when 'Арендованный' then 'Арендованный' when 'Возвратный' then 'Арендованный' when 'Sinorail' then 'Арендованный' when 'Малшы' then 'Арендованный'
  end
$$;

create or replace function public.customs_estimates(ids uuid[]) returns table (id uuid, amount numeric)
language sql stable security definer set search_path = public as $$
  select s.id, g.amount from shipments s left join clients c on c.id = s.client_id
  cross join lateral (select g.amount from customs_grid g
    where g.direction = public.customs_direction(s.destination_city, c.is_russia) and g.container_size = s.container_size
      and (g.container_owner is null or g.container_owner = public.customs_owner(s.container_type)) and g.weight_t >= s.weight_tons
    order by g.weight_t, (g.container_owner is null) limit 1) g
  where s.id = any(ids) and s.weight_tons > 0 and (select public.get_user_role()) in ('admin','manager','accountant') $$;
