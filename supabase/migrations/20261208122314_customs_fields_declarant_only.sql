-- Customs results (corridor, release, declaration) are set only by declarants or admins.
-- Service/cron/bot (no user) pass; a manager re-requesting a declaration may reset declaration_at to null.
-- Already applied on the live database (with 20261208122326, which set search_path to public); kept here so the repo matches.
create or replace function public.customs_fields_guard() returns trigger language plpgsql security definer set search_path to public as $$
begin
  if auth.uid() is null or public.get_user_role() in ('admin', 'declarant') then return new; end if;
  if new.customs_corridor is distinct from old.customs_corridor
     or new.release_date is distinct from old.release_date
     or (new.declaration_at is distinct from old.declaration_at and new.declaration_at is not null) then
    raise exception 'Таможенные данные меняет только декларант' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists customs_fields_guard on public.shipments;
create trigger customs_fields_guard before update on public.shipments for each row execute function public.customs_fields_guard();
