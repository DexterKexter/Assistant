-- «Перевозчик не подтвердил заявку»: every day at 9:00 Almaty (UTC+5), to the director and managers in private.
select cron.schedule('tg-requests-daily', '0 4 * * *', $$
  select net.http_post(url := 'https://crm.sti-cargo.com/api/telegram/requests-daily', body := '{}'::jsonb)
$$);
