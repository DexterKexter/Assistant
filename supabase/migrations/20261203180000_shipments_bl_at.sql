-- «Что дальше»: bill of lading (sea) or rail waybill (СМГС) received, marked by hand.
alter table public.shipments add column if not exists bl_at date;
