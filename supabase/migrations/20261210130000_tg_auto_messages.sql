-- «Авто перевозка» Telegram group: the bot's current message (an album = several ids) per container,
-- so the next one replaces it instead of piling up.
create table public.tg_auto_messages (
  shipment_id uuid primary key references public.shipments(id) on delete cascade,
  message_ids bigint[] not null
);
-- No policies: only the bot (service role) reads and writes.
alter table public.tg_auto_messages enable row level security;
revoke all on public.tg_auto_messages from anon, authenticated;
