-- «Процесс»: who added / changed each card and when, plus a log of every change (deletes included).
alter table public.process_steps
  add column if not exists created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  add column if not exists updated_by uuid references public.profiles(id) on delete set null,
  add column if not exists updated_at timestamptz;

create table if not exists public.process_steps_log (
  id bigint generated always as identity primary key,
  step_id uuid,
  action text not null check (action in ('added', 'changed', 'deleted')),
  title text not null,
  parent_title text,
  by_user uuid references public.profiles(id) on delete set null default auth.uid(),
  at timestamptz not null default now()
);
alter table public.process_steps_log enable row level security;
create policy "process log: staff read" on public.process_steps_log for select to authenticated
  using ((select get_user_role()) in ('admin', 'manager', 'accountant', 'declarant', 'auto'));

-- A card's author and last editor are set by the database (not the page), and every change lands in the log.
create or replace function public.process_steps_track() returns trigger
language plpgsql security definer set search_path to '' as $$
declare parent text;
begin
  if tg_op = 'UPDATE' then
    if new.title is not distinct from old.title and new.note is not distinct from old.note
       and new.icon is not distinct from old.icon and new.actors is not distinct from old.actors then
      return new; -- only the order moved (an operation inserted before it): not a change of the card
    end if;
    new.updated_by := auth.uid(); new.updated_at := now();
  end if;
  select title into parent from public.process_steps where id = coalesce(new.parent_id, old.parent_id);
  insert into public.process_steps_log (step_id, action, title, parent_title)
  values (coalesce(new.id, old.id), case tg_op when 'INSERT' then 'added' when 'UPDATE' then 'changed' else 'deleted' end,
          coalesce(new.title, old.title), parent);
  return coalesce(new, old);
end $$;

drop trigger if exists process_steps_track on public.process_steps;
create trigger process_steps_track before insert or update or delete on public.process_steps
  for each row execute function public.process_steps_track();
