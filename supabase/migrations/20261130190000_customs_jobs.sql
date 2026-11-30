-- Customs-only jobs («Таможня»): we take the cargo at customs in Kazakhstan, clear it and send it on by truck
-- (it stays in KZ or goes to RF). Same table as shipments, marked by kind; they stay out of «Перевозки» and «Воронка».
-- Stages: customs_date (at customs) → release_date (released) → truck_date (truck sent) → delivery_date.
alter table public.shipments
  add column if not exists kind text not null default 'shipment' check (kind in ('shipment', 'customs')),
  add column if not exists truck_date date;
create index if not exists shipments_kind_idx on public.shipments (kind);
