-- Tracking says the container is at the last point before Kazakhstan: staff alerted and tasks made once, at this time.
alter table public.shipments add column pre_border_at timestamptz;
