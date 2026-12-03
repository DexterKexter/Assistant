-- «Что дальше»: invoice received (marked by hand; invoice and packing list share excel_files, so a file alone can't tell them apart).
alter table public.shipments add column invoice_at date;
