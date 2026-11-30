-- «Авто доставка»: truck from the KZ border/port to the client, USD like the other shipment costs.
alter table public.shipments add column if not exists truck_cost numeric;
