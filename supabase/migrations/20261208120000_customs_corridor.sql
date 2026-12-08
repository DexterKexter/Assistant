-- Customs corridor the risk system gave the declaration: green (released), yellow (documents checked), red (inspection).
alter table public.shipments add column if not exists customs_corridor text check (customs_corridor in ('green', 'yellow', 'red'));
