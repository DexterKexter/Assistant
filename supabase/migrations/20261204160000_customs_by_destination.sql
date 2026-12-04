-- Customs grid direction comes from where the container goes, not from the client: a Russian client can ship to Almaty
-- and a Kazakh one to Moscow. A Kazakh destination city → «РК», any other city → «РФ»; no city → the client's flag as before.
-- ponytail: a fixed list of Kazakh cities — a country column on the cities reference if new ones keep appearing
create or replace function public.customs_direction(city text, client_ru boolean) returns text
language sql immutable as $$
  select case
    when nullif(trim(city), '') is null then case when client_ru then 'РФ' else 'РК' end
    when lower(trim(city)) = any (array['алматы','астана','нур-султан','актау','шымкент','кызылорда','актобе','караганды','караганда',
      'петропавл','петропавловск','оскемен','усть-каменогорск','семей','тараз','атырау','уральск','орал','павлодар','костанай',
      'талдыкорган','туркестан','кокшетау','жезказган','экибастуз','темиртау','конаев','хоргос','жаркент','сарыагаш','сары-агаш']) then 'РК'
    else 'РФ' end
$$;

create or replace function public.customs_estimates(ids uuid[]) returns table (id uuid, amount numeric)
language sql stable security definer set search_path = public as $$
  select s.id, g.amount from shipments s left join clients c on c.id = s.client_id
  cross join lateral (select g.amount from customs_grid g
    where g.direction = public.customs_direction(s.destination_city, c.is_russia) and g.container_size = s.container_size
      and (g.container_owner is null or g.container_owner = s.container_type) and g.weight_t >= s.weight_tons
    order by g.weight_t, (g.container_owner is null) limit 1) g
  where s.id = any(ids) and s.weight_tons > 0 and (select public.get_user_role()) in ('admin','manager','accountant') $$;
