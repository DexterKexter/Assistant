-- Simpler customs grid: destination (РК / РФ / РК → РФ), container size, container ownership (from Справочники), weight, price.
alter table public.customs_grid add column if not exists container_owner text;
update public.customs_grid set container_owner = 'Собственный' where note = 'собственный контейнер' and container_owner is null;

-- Container ownership as a Справочники list (same values as the shipment form).
insert into public.reference_items (category, name)
select 'container_type', n from unnest(array['Выкупной', 'Возвратный', 'Собственный', 'Малшы', 'Арендованный', 'Sinorail']) n
where not exists (select 1 from public.reference_items r where r.category = 'container_type' and r.name = n);
