import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { createServiceClient } from '@/lib/crm'
import { TEXTS, type Lang } from '@/lib/support'
import { tgCall } from '@/lib/telegram'

// Support tickets for the service that fixes them. Server to server: «Authorization: Bearer <secret>».
// Shows and changes only tickets their author confirmed, nothing else.

// The environment holds only the SHA-256 of the secret, so reading the settings does not open this route.
const sha = (s: string) => createHash('sha256').update(s).digest()
function allowed(req: Request) {
  const expected = process.env.SUPPORT_TICKETS_SECRET_SHA256 ?? ''
  const given = req.headers.get('authorization')?.match(/^Bearer (\S+)$/)?.[1]
  return /^[0-9a-f]{64}$/.test(expected) && !!given && timingSafeEqual(sha(given), Buffer.from(expected, 'hex'))
}
const fail = (status: number, error: string) => Response.json({ error }, { status })

// New tickets, oldest first.
export async function GET(req: Request) {
  if (!allowed(req)) return fail(401, 'unauthorized')
  const { data, error } = await createServiceClient().from('support_tickets')
    .select('id, chat_id, chat_title, message_id, from_id, from_name, text, summary, lang, status, created_at, confirmed_at, updated_at')
    .eq('status', 'new').not('confirmed_at', 'is', null).order('id').limit(100)
  return error ? fail(500, 'database error') : Response.json({ tickets: data })
}

const PATCH_BODY = z.object({ id: z.number().int().positive(), status: z.enum(['approved', 'rejected', 'done']) })

// { id, status }. «done» is final and answers the original message «Исправлено», once.
export async function PATCH(req: Request) {
  if (!allowed(req)) return fail(401, 'unauthorized')
  const body = PATCH_BODY.safeParse(await req.json().catch(() => null))
  if (!body.success) return fail(400, 'expected { id, status: approved | rejected | done }')
  const { id, status } = body.data
  const db = createServiceClient()
  const { data: ticket, error } = await db.from('support_tickets').select('status, chat_id, message_id, lang')
    .eq('id', id).not('confirmed_at', 'is', null).maybeSingle()
  if (error) return fail(500, 'database error')
  if (!ticket) return fail(404, 'ticket not found')
  if (ticket.status === status) return Response.json({ id, status })
  if (ticket.status === 'done') return fail(409, 'ticket is already done')

  // Only from the status just read: of two parallel calls one wins, so «Исправлено» goes out once.
  const move = (from: string, to: string) => db.from('support_tickets').update({ status: to, updated_at: new Date().toISOString() })
    .eq('id', id).eq('status', from).select('id').maybeSingle()
  const moved = await move(ticket.status, status)
  if (moved.error) return fail(500, 'database error')
  if (!moved.data) return fail(409, 'ticket was changed by another call')
  if (status === 'done') {
    const sent = await tgCall('sendMessage', {
      chat_id: ticket.chat_id, text: TEXTS[ticket.lang as Lang].done,
      reply_parameters: { message_id: ticket.message_id, allow_sending_without_reply: true },
    }, 'Поддержка')
    // Not told — not done: the status goes back so the call can be repeated.
    if (!sent.ok) {
      await move('done', ticket.status)
      return fail(502, 'telegram did not take the answer, status not changed')
    }
  }
  return Response.json({ id, status })
}
