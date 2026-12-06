-- A request can be deleted only while it is still a plan: no container yet and no shipment made from it.
create or replace function public.cargo_request_delete_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if old.shipment_id is not null then
    raise exception 'Нельзя удалить заявку: по ней уже создана перевозка' using errcode = 'P0001';
  end if;
  if old.container_number is not null or old.carrier_provided_at is not null then
    raise exception 'Нельзя удалить заявку: контейнер уже поставлен' using errcode = 'P0001';
  end if;
  return old;
end $$;

create trigger cargo_requests_delete_guard before delete on public.cargo_requests
  for each row execute function public.cargo_request_delete_guard();
