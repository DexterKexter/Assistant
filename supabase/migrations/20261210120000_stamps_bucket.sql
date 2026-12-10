-- Suppliers' stamps and directors' signatures for contracts: <BIN>/seal.png, <BIN>/sign.png. Private: staff read, admins upload.
insert into storage.buckets (id, name, public) values ('stamps', 'stamps', false) on conflict (id) do nothing;
create policy stamps_staff_read on storage.objects for select to authenticated
  using (bucket_id = 'stamps' and (select get_user_role()) in ('admin', 'manager', 'accountant'));
create policy stamps_admin_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'stamps' and (select get_user_role()) = 'admin');
