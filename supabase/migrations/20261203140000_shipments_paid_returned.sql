-- «Что дальше» checklist: client paid (marked by hand, no amounts — finance logic is separate) and empty container returned (Возвратный only).
alter table public.shipments add column paid_at date, add column returned_at date;
