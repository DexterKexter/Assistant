-- «Нет бумаг от клиента»: 10:00 and 18:00 Almaty (UTC+5). The route sends the evening run to the «Растаможка» group only.
select cron.alter_job((select jobid from cron.job where jobname = 'tg-papers-daily'), schedule := '0 5,13 * * *');
