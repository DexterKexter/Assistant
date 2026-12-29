-- Journal of every message the bot sends: chat, message id, category (first line of the text), text.
-- Lets us find a message later and delete it; edits rewrite the row, deletions set deleted_at.
create table public.tg_sent (
  chat_id bigint not null,
  message_id bigint not null,
  chat_title text,
  chat_type text,
  kind text,
  method text,
  text text,
  sent_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz,
  primary key (chat_id, message_id)
);
create index tg_sent_sent_at_idx on public.tg_sent (sent_at desc);
-- No policies: only the bot (service role) reads and writes.
alter table public.tg_sent enable row level security;
revoke all on public.tg_sent from anon, authenticated;
