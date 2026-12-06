-- Chat list in one round trip: last message and unread count for each of my conversations
-- (the page used to send two queries per conversation).
-- security invoker: RLS on messages/conversation_members still applies.
create or replace function public.my_conversation_summaries()
returns table (conversation_id uuid, last_message jsonb, unread_count integer)
language sql
stable
security invoker
set search_path = public
as $$
  select cm.conversation_id,
    (select to_jsonb(m) from public.messages m
      where m.conversation_id = cm.conversation_id
      order by m.created_at desc limit 1),
    (select count(*)::int from public.messages m
      where m.conversation_id = cm.conversation_id
        and m.created_at > cm.last_read_at
        and m.sender_id <> auth.uid())
  from public.conversation_members cm
  where cm.profile_id = auth.uid()
$$;

grant execute on function public.my_conversation_summaries() to authenticated;
