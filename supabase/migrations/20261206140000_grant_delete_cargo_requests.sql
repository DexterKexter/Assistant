-- The request card has a delete button; RLS (cargo_requests_staff) limits it to admin/manager. Items, attachments, replies and notifications go by cascade.
grant delete on public.cargo_requests to authenticated;
