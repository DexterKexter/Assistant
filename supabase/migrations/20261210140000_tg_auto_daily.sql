-- Morning digest to the «Авто перевозка» group: remember its message, so the next one replaces it.
alter table public.tg_daily_sent add column message_id bigint;

-- 09:00 Almaty, like the customs digest.
select cron.schedule('tg-auto-daily', '0 4 * * *', $job$
  select net.http_post(url := 'https://crm.sti-cargo.com/api/telegram/auto-daily', body := '{}'::jsonb)
$job$);
