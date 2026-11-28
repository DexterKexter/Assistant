-- Port weighbridge ticket fields, filled by the Telegram bot from the carrier's photo/PDF (were only a line in notes).
alter table public.shipments
  add column seal_number text,
  add column weighbridge_ticket text,
  add column gross_kg numeric;
