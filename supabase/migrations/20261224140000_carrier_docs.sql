-- What was really sent to the carrier's Telegram group: one entry per file — { url, chat, at }.
-- «UPDATED — the previous file is no longer valid» is said only when that group got another file of the same paper
-- (invoice / packing list) before; the shipment window shows the day a file went out.
-- Files sent before this migration are not on record: the first file after it goes out without «UPDATED».
alter table public.shipments add column carrier_docs jsonb not null default '[]'::jsonb;
