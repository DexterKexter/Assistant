-- The bot's weighing now also sets «Экспорт» (departure_date) in the same update. The client's «weighed» + «packing list»
-- WhatsApp used to need an empty departure date; now the check is «not departed before this update», so they still go out.
create or replace function public.queue_shipment_notification() returns trigger
language plpgsql security definer set search_path to '' as $function$
declare
  events text[] := '{}';
  e text;
  recent date := current_date - 7;
  delay interval;
begin
  if tg_op = 'UPDATE' and new.tracking_at is distinct from old.tracking_at then return new; end if;

  select case when c.is_test then interval '0' else interval '10 minutes' end into delay
  from public.clients c where c.id = new.client_id and c.wa_notify;
  if delay is null then return new; end if;

  if tg_op = 'INSERT' then
    events := array['created'];
  else
    if old.weight_tons is null and new.weight_tons > 0 and old.departure_date is null then events := events || array['weighed', 'packing_list']; end if;
    if old.departure_date is null and new.departure_date >= recent then events := events || array['departed']; end if;
    if old.arrival_date is null and new.arrival_date >= recent then events := events || array['border']; end if;
    if (old.delivery_date is null and new.delivery_date >= recent)
       or (not coalesce(old.is_completed, false) and new.is_completed and new.delivery_date is null) then
      events := events || array['delivered'];
    end if;
  end if;

  foreach e in array events loop
    insert into public.crm_notifications (shipment_id, event, send_after)
    values (new.id, e, now() + delay + case when e = 'packing_list' then interval '1 minute' else interval '0' end)
    on conflict (shipment_id, event) do update
      set status = 'pending', send_after = excluded.send_after, error = null
      where public.crm_notifications.status = 'cancelled';
  end loop;
  return new;
end $function$;
