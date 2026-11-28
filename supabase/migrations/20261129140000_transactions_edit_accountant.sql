-- Operations are edited and deleted only by the accountant (and admins). Managers see and add them.
drop policy if exists "Staff full access transactions" on transactions;
create policy "Admin full transactions" on transactions for all
  using (get_user_role() = 'admin') with check (get_user_role() = 'admin');
create policy "Manager read transactions" on transactions for select using (get_user_role() = 'manager');
create policy "Manager add transactions" on transactions for insert with check (get_user_role() = 'manager');
