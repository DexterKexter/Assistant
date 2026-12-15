-- «Растаможка»: «На таможне» goes out only once customs_date is set (a border arrival alone is not customs),
-- and a yellow/red corridor is its own message. Green sets the release date, so «Выпущен» already covers it.

alter table public.tg_stage_queue drop constraint tg_stage_queue_stage_check;
alter table public.tg_stage_queue add constraint tg_stage_queue_stage_check check (stage in ('customs','released','truck','delivered','corridor'));

create or replace function public.queue_customs_stage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  st text := public.customs_stage(new);
  was text := public.customs_stage(old);
  d date := case st when 'released' then new.release_date else new.customs_date end;
begin
  if st = 'customs' and new.customs_date is null then st := null; end if;
  if was = 'customs' and old.customs_date is null then was := null; end if;
  if st in ('customs', 'released') and st is distinct from was
     and coalesce(d, current_date) >= current_date - 7 then
    insert into public.tg_stage_queue (shipment_id, stage) values (new.id, st);
  end if;
  if new.customs_corridor in ('yellow', 'red') and new.customs_corridor is distinct from old.customs_corridor
     and new.release_date is null then
    insert into public.tg_stage_queue (shipment_id, stage) values (new.id, 'corridor');
  end if;
  return new;
end $$;
revoke all on function public.queue_customs_stage() from public, anon, authenticated;

drop trigger shipments_queue_customs_stage on public.shipments;
create trigger shipments_queue_customs_stage
after insert or update of arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed, customs_corridor on public.shipments
for each row execute function public.queue_customs_stage();
