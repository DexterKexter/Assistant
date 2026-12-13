-- Delivery from customs to the destination city: by rail or by truck. Empty = not chosen.
alter table cargo_requests add column if not exists transport text check (transport in ('rail', 'truck'));
