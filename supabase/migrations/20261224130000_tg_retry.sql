-- Telegram sends that failed for good (after the retry): what, where, why. Server logs live one day; this stays.
create table public.tg_failures (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  method text not null,
  chat_id bigint,
  error text not null,
  text text
);
-- No policies: only the bot (service role) reads and writes.
alter table public.tg_failures enable row level security;
revoke all on public.tg_failures from anon, authenticated;

-- Daily digests give their day back when Telegram did not take the message, so two more calls 15 minutes apart
-- finish what the first could not. A digest that went out answers «already» to the extra calls.
-- tg-release-remind keeps one call a day: it has no day claim, a second call would repeat every reminder.
select cron.alter_job((select jobid from cron.job where jobname = 'tg-customs-daily'), schedule := '0,15,30 4 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'tg-auto-daily'), schedule := '0,15,30 4 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'tg-requests-daily'), schedule := '0,15,30 4 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'tg-tracking-daily'), schedule := '0,15,30 4 * * *');
select cron.alter_job((select jobid from cron.job where jobname = 'tg-papers-daily'), schedule := '0,15,30 5,13 * * *');
