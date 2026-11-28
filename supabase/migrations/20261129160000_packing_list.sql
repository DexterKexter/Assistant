-- Packing list sent by the client through the loading link: [{name, qty, weight_kg}], replaced on each submit.
alter table shipments add column if not exists packing_list jsonb;
-- Photo/PDF auto-parse on the public page costs a model call: capped per link.
alter table loading_links add column if not exists parse_count int not null default 0;
