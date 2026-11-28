-- A transaction lands on an account; with another currency it carries the rate and the amount that reached the account.
alter table public.transactions
  add column if not exists account_id uuid references public.accounts(id) on delete restrict,
  add column if not exists account_amount numeric(16, 2),
  add column if not exists rate numeric(14, 6),
  add column if not exists counterparty text check (length(counterparty) <= 200),
  add column if not exists created_by uuid references public.profiles(id) on delete set null,
  add column if not exists source text not null default 'web' check (source in ('web', 'telegram'));
create index if not exists transactions_account_idx on public.transactions(account_id);

-- /income drafts waiting for the "Записать" button in Telegram. Only the webhook (service role) touches them.
create table if not exists public.telegram_income_drafts (
  id uuid primary key default gen_random_uuid(),
  telegram_id bigint not null,
  data jsonb not null,
  created_at timestamptz not null default now()
);
alter table public.telegram_income_drafts enable row level security;
