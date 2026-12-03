-- «Что дальше» checklist: the day we got the client's bank details, and the day the contract with the client was made
-- (a contract PDF attached to the shipment also counts as made).
alter table public.shipments add column requisites_at date, add column contract_at date;
