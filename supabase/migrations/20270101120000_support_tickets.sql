-- Support tickets from the team's Telegram groups. A row appears when the bot asks the author «Вы хотите исправить…?»;
-- it becomes a ticket only when the author presses «Да» (confirmed_at). «Нет» = rejected with confirmed_at null.
-- id is the ticket number people see; questions answered «Нет» leave gaps in it.
create table public.support_tickets (
  id bigint generated always as identity primary key,
  chat_id bigint not null,
  chat_title text,
  message_id bigint not null,
  from_id bigint not null,
  from_name text not null default '',
  text text not null,
  summary text not null,
  lang text not null check (lang in ('ru', 'kk', 'en')),
  status text not null default 'new' check (status in ('new', 'approved', 'rejected', 'done')),
  created_at timestamptz not null default now(),
  confirmed_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (chat_id, message_id)
);
create index support_tickets_from_idx on public.support_tickets (from_id, created_at desc);
-- No policies: only the server (service role) reads and writes.
alter table public.support_tickets enable row level security;
revoke all on public.support_tickets from anon, authenticated;
