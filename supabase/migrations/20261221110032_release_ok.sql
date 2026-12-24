-- «Добро» after customs release: who gave it and when. A daily reminder for released containers still waiting for it.
-- Already applied on the live database; kept here so the repo matches.
alter table public.shipments add column if not exists release_ok_at timestamptz, add column if not exists release_ok_by text;
select cron.schedule('tg-release-remind', '0 4 * * *', $$ select net.http_post(url := 'https://crm.sti-cargo.com/api/telegram/release-remind', body := '{}'::jsonb) $$);
