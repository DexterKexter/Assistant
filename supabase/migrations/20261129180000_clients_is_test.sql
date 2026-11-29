-- Our own test clients (the team testing on itself): WhatsApp notifications go out at once, without the 10-minute undo delay.
alter table public.clients add column is_test boolean not null default false;
update public.clients set is_test = true
where id in ('7e7aeab6-d828-4b4d-a826-cd9da1e5b11e', '48d655d9-2c56-408e-afc6-f2025ae2d6b4', '00031bd0-7069-4eaa-85db-8dadc963bc89'); -- Димаш / Нуржан Тестовый, тест Ера

create or replace function public.queue_shipment_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  events text[] := '{}';
  e text;
  recent date := current_date - 7;  -- a date typed in for an old shipment is bookkeeping, not news
  delay interval;
begin
  select case when c.is_test then interval '0' else interval '10 minutes' end into delay
  from public.clients c where c.id = new.client_id and c.wa_notify;
  if delay is null then return new; end if;  -- no client, or notifications off

  if tg_op = 'INSERT' then
    events := array['created'];
  else
    -- Only while the container hasn't left: weight typed in for an old shipment is not news.
    if old.weight_tons is null and new.weight_tons > 0 and new.departure_date is null then events := events || array['weighed', 'packing_list']; end if;
    if old.departure_date is null and new.departure_date >= recent then events := events || 'departed'; end if;
    if old.arrival_date is null and new.arrival_date >= recent then events := events || 'border'; end if;
    if (old.delivery_date is null and new.delivery_date >= recent)
       or (not coalesce(old.is_completed, false) and new.is_completed and new.delivery_date is null) then
      events := events || 'delivered';
    end if;
  end if;

  foreach e in array events loop
    -- 10 minutes to notice and undo a mistake (none for test clients); the packing-list link right after the weight message.
    insert into public.crm_notifications (shipment_id, event, send_after)
    values (new.id, e, now() + delay + case when e = 'packing_list' then interval '1 minute' else interval '0' end)
    on conflict (shipment_id, event) do update
      set status = 'pending', send_after = excluded.send_after, error = null
      where public.crm_notifications.status = 'cancelled';
  end loop;
  return new;
end $$;

create or replace function public.queue_request_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  delay interval;
begin
  if coalesce(new.is_demo, false) then return new; end if;
  select case when c.is_test then interval '0' else interval '10 minutes' end into delay
  from public.clients c where c.id = new.client_id and c.wa_notify;
  if delay is null then return new; end if;
  insert into public.crm_notifications (request_id, event, send_after)
  values (new.id, 'request_created', now() + delay)
  on conflict (request_id, event) do nothing;
  return new;
end $$;

-- Already queued for them: due now.
update public.crm_notifications n set send_after = now()
where n.status = 'pending' and exists (
  select 1 from public.clients c
  left join public.shipments s on s.client_id = c.id and s.id = n.shipment_id
  left join public.cargo_requests r on r.client_id = c.id and r.id = n.request_id
  where c.is_test and (s.id is not null or r.id is not null));
