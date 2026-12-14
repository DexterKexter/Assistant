-- «Tracking update, please»: every day at 9:00 Almaty (UTC+5), to each carrier's Telegram group.
select cron.schedule('tg-tracking-daily', '0 4 * * *', $$
  select net.http_post(url := 'https://crm.sti-cargo.com/api/telegram/tracking-daily', body := '{}'::jsonb)
$$);
