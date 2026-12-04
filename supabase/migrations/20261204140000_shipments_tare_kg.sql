-- Empty container weight (TARE painted on the door), read off the carrier's photo when the container is provided.
-- Cargo net = weighbridge net − tare_kg; falls back to a typical tare by size when unknown.
alter table public.shipments add column if not exists tare_kg integer;
