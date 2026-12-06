-- Bill of lading as read by the bot from a carrier group (/BL): number, shipper, consignee, vessel, ports, container type, tare, date.
alter table public.shipments add column if not exists bl jsonb;
