-- Carrier confirmed in Telegram that the container is provided ("request 0022 container provided MSKU1234567").
alter table public.cargo_requests
  add column if not exists carrier_provided_at timestamptz,
  add column if not exists carrier_provided_by text;
