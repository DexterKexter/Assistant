-- Route points between the origin and the Kazakhstan border:
-- port = transshipment sea port (Бандар-Аббас / Циндао / Поти), its arrival date is the existing export_date;
-- via = intermediate point (Амирабад / Сарахс / Хоргос) with its own arrival date.
alter table public.shipments
  add column if not exists port text,
  add column if not exists via text,
  add column if not exists via_date date;

-- Pick lists in Справочники.
insert into public.reference_items (category, name)
select c, n from (values ('port', 'Бандар-Аббас'), ('port', 'Циндао'), ('port', 'Поти'),
                         ('via', 'Амирабад'), ('via', 'Сарахс'), ('via', 'Хоргос')) v(c, n)
where not exists (select 1 from public.reference_items r where r.category = v.c and r.name = v.n);
