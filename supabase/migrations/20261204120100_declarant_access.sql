-- Declaration card: declarant_request_at = the client's packing list came in (card opens on «Таможня»),
-- declaration_at = the declarant marked the declaration ready.
alter table public.shipments add column if not exists declarant_request_at timestamptz, add column if not exists declaration_at date;

-- Declarants read what a declaration needs and mark it ready (same shape as the accountant's access).
create policy "Declarant read shipments" on public.shipments for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant update shipments" on public.shipments for update using (get_user_role() = 'declarant'::user_role) with check (get_user_role() = 'declarant'::user_role);
create policy "Declarant read clients" on public.clients for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant read recipients" on public.recipients for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant read senders" on public.senders for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant read carriers" on public.carriers for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant read documents" on public.documents for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant read loading links" on public.loading_links for select using (get_user_role() = 'declarant'::user_role);
create policy "Declarant view profiles" on public.profiles for select using (get_user_role() = 'declarant'::user_role);
