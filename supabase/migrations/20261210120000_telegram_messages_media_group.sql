-- Telegram delivers an album as separate messages sharing media_group_id: kept so a /draft album gets one «Confirm».
alter table public.telegram_messages add column if not exists media_group_id text;
