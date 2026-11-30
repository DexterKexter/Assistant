-- Manager's numbers on a request, copied into the shipment it becomes (shipments.delivery_cost / price, USD).
alter table public.cargo_requests
  add column if not exists delivery_cost numeric,
  add column if not exists price numeric;
