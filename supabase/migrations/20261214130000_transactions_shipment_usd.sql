-- A client's payment is tied to one shipment (shipment_id). The shipment price is in USD while the payment
-- may come in another currency, so how many dollars it closes on the shipment is typed in by hand.
alter table transactions add column if not exists shipment_usd numeric check (shipment_usd >= 0);
