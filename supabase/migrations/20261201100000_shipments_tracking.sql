-- Latest tracking status from the carrier's Telegram group (read by the bot off a status table / text), and when it came.
alter table public.shipments add column tracking_status text, add column tracking_at timestamptz;
