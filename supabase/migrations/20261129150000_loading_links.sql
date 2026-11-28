-- Link sent to the sender/loader: a public page (/load/<token>) where they fill seal, weight, cargo and attach photos/documents.
create table loading_links (
  token text primary key,
  shipment_id uuid not null references shipments(id) on delete cascade,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  submitted_at timestamptz,
  submit_count int not null default 0
);
create index on loading_links (shipment_id);
alter table loading_links enable row level security;
-- Staff create and see links; the public page reads and writes through the server (service role).
create policy "Staff read loading links" on loading_links for select using (get_user_role() in ('admin', 'manager', 'accountant'));
create policy "Staff create loading links" on loading_links for insert with check (get_user_role() in ('admin', 'manager'));
