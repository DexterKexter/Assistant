-- «Авто»: the truck leg from the KZ border / customs to the client. truck_date and truck_cost already exist;
-- here: which truck, who drives it and which carrier runs it.
-- truck_carrier_id is a carriers.id WITHOUT a foreign key on purpose: a second FK to carriers makes every
-- existing `carrier:carriers(name)` embed ambiguous for PostgREST (PGRST201) and breaks the app.
alter table public.shipments
  add column if not exists truck_number text,
  add column if not exists truck_driver text, -- name + phone, one line
  add column if not exists truck_carrier_id uuid;
alter table public.shipments drop constraint if exists shipments_truck_carrier_id_fkey;
