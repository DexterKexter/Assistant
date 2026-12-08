-- «Растаможка» Telegram group: one message each time a container's customs stage changes
-- (На таможне → Выпущен → Авто в пути → Доставлен). A trigger queues it; a minutely job asks the app to send.

create table public.tg_stage_queue (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete cascade,
  stage text not null check (stage in ('customs','released','truck','delivered')),
  changed_at timestamptz not null default now(),
  sent_at timestamptz,
  error text
);
create index tg_stage_queue_pending_idx on public.tg_stage_queue(changed_at) where sent_at is null;
alter table public.tg_stage_queue enable row level security;
revoke all on public.tg_stage_queue from anon, authenticated;

-- Same rules as customsStage() in src/lib/customs-job.ts; null = not at customs yet.
create or replace function public.customs_stage(s public.shipments) returns text
language sql immutable set search_path = '' as $$
  select case
    when s.delivery_date is not null or coalesce(s.is_completed, false) then 'delivered'
    when s.truck_date is not null then 'truck'
    when s.release_date is not null then 'released'
    when s.customs_date is not null or s.arrival_date is not null then 'customs'
  end
$$;

create or replace function public.queue_customs_stage() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  st text := public.customs_stage(new);
  d date := case st when 'delivered' then new.delivery_date when 'truck' then new.truck_date
                    when 'released' then new.release_date else coalesce(new.customs_date, new.arrival_date) end;
begin
  -- Only real moves: stage changed (null = not at the border yet; on insert old is null, so a new customs order counts), and not an old date typed in afterwards.
  if st is not null and st is distinct from public.customs_stage(old)
     and coalesce(d, current_date) >= current_date - 7 then
    insert into public.tg_stage_queue (shipment_id, stage) values (new.id, st);
  end if;
  return new;
end $$;
revoke all on function public.queue_customs_stage() from public, anon, authenticated;

create trigger shipments_queue_customs_stage
after insert or update of arrival_date, customs_date, release_date, truck_date, delivery_date, is_completed on public.shipments
for each row execute function public.queue_customs_stage();

select cron.schedule('tg-customs-stage', '* * * * *', $job$
  select net.http_post(url := 'https://crm.sti-cargo.com/api/telegram/customs-stage', body := '{}'::jsonb)
  where exists (select 1 from public.tg_stage_queue where sent_at is null)
$job$);
