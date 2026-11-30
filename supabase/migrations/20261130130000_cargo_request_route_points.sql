-- Route points on a request, copied into the shipment it becomes (shipments.port / via / destination_station).
-- cargo_requests.via already holds the carrier-facing English border name, so the new ones get their own columns.
alter table public.cargo_requests
  add column if not exists port text,
  add column if not exists transit text,
  add column if not exists station text;
