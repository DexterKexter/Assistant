-- Port waybill read by the bot, waiting for the carrier's "Yes, confirm" (too big for callback_data).
create table if not exists public.telegram_carrier_drafts (
  id uuid primary key default gen_random_uuid(),
  from_id bigint not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
-- No policies: only the bot (service role) reads and writes.
alter table public.telegram_carrier_drafts enable row level security;
