-- A packing list uploaded as a file (not typed into the loading link): the date it came.
alter table public.shipments add column if not exists packing_at date;
