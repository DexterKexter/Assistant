-- Contract generator: party requisites (buyer = client's company, supplier = recipient) and per-shipment contract fields.
alter table public.clients
  add column legal_name text,   -- ООО «Гарант Моторс»
  add column signer text,       -- в лице генерального директора Болдырева В.А.
  add column signer_short text, -- Болдырев В.А.
  add column requisites text;   -- ИНН, КПП, адрес, банк — как в разделе 13
alter table public.recipients
  add column legal_name text,
  add column signer text,
  add column signer_short text,
  add column requisites text;
-- { no, date, city, inv_no, items[{name, qty, price}], currency, address, payment_days, delivery_days, with_delivery }
alter table public.shipments add column contract jsonb;
-- Supplier bank details for the «Счет на оплату» payment sample (БИН, ИИК, Кбе, банк, БИК)
alter table public.recipients add column bin text, add column iik text, add column kbe text, add column bank text, add column bik text;
