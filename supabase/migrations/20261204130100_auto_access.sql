-- Same shape as the declarant: read the shipment and its parties, update it (truck, dates), read documents.
create policy "Auto read shipments" on public.shipments for select using (get_user_role() = 'auto'::user_role);
create policy "Auto update shipments" on public.shipments for update using (get_user_role() = 'auto'::user_role) with check (get_user_role() = 'auto'::user_role);
create policy "Auto read clients" on public.clients for select using (get_user_role() = 'auto'::user_role);
create policy "Auto read recipients" on public.recipients for select using (get_user_role() = 'auto'::user_role);
create policy "Auto read senders" on public.senders for select using (get_user_role() = 'auto'::user_role);
create policy "Auto read carriers" on public.carriers for select using (get_user_role() = 'auto'::user_role);
create policy "Auto read documents" on public.documents for select using (get_user_role() = 'auto'::user_role);
create policy "Auto view profiles" on public.profiles for select using (get_user_role() = 'auto'::user_role);
