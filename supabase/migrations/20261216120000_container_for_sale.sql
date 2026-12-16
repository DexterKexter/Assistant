-- Sinorail container we buy from the carrier and later sell on to Sinorail: the carrier must see it as SOC.
alter table cargo_requests add column if not exists for_sale boolean not null default false;
alter table shipments add column if not exists for_sale boolean not null default false;
