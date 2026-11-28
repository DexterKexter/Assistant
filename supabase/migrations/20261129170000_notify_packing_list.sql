-- WhatsApp "fill in the packing list" (template packing_list_request): queued right after the "weighed" message.
-- The app skips it if the client already sent the list (shipments.packing_list or a submitted loading link).
alter table public.crm_notifications drop constraint crm_notifications_event_check;
alter table public.crm_notifications add constraint crm_notifications_event_check
  check (event in ('created','weighed','packing_list','departed','border','delivered','request_created'));

create or replace function public.queue_shipment_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  events text[] := '{}';
  e text;
  recent date := current_date - 7;  -- a date typed in for an old shipment is bookkeeping, not news
begin
  if new.client_id is null or not exists (select 1 from public.clients c where c.id = new.client_id and c.wa_notify) then
    return new;
  end if;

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
    -- 10 minutes to notice and undo a mistake; the packing-list link a minute later, after the weight message.
    insert into public.crm_notifications (shipment_id, event, send_after)
    values (new.id, e, now() + case when e = 'packing_list' then interval '11 minutes' else interval '10 minutes' end)
    on conflict (shipment_id, event) do update
      set status = 'pending', send_after = excluded.send_after, error = null
      where public.crm_notifications.status = 'cancelled';
  end loop;
  return new;
end $$;
