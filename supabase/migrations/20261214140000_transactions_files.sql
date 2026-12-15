-- Receipts, transfer screenshots and other papers attached to an operation (links into the shipment-docs bucket).
alter table transactions add column if not exists files text[] not null default '{}';
