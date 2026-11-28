-- WhatsApp "request created" (template request_created): queued when a cargo request with a client is saved.
-- Same queue and 10-minute undo window as the shipment notifications; a row is for a shipment or for a request.
alter table public.crm_notifications
  add column request_id uuid references public.cargo_requests(id) on delete cascade,
  alter column shipment_id drop not null,
  add constraint crm_notifications_target check (num_nonnulls(shipment_id, request_id) = 1),
  add constraint crm_notifications_request_event unique (request_id, event);

alter table public.crm_notifications drop constraint crm_notifications_event_check;
alter table public.crm_notifications add constraint crm_notifications_event_check
  check (event in ('created','weighed','departed','border','delivered','request_created'));

create or replace function public.queue_request_notification() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.client_id is null or coalesce(new.is_demo, false)
     or not exists (select 1 from public.clients c where c.id = new.client_id and c.wa_notify) then
    return new;
  end if;
  insert into public.crm_notifications (request_id, event, send_after)
  values (new.id, 'request_created', now() + interval '10 minutes')
  on conflict (request_id, event) do nothing;
  return new;
end $$;

revoke all on function public.queue_request_notification() from public, anon, authenticated;

create trigger cargo_requests_queue_notification
after insert on public.cargo_requests
for each row execute function public.queue_request_notification();
