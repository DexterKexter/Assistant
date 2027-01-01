import { RASTAMOZHKA_CHAT, releaseOkButton } from '@/lib/release-ok'
import { after } from 'next/server'
import { FINANCE_CHAT, FINOP_CHAT } from '@/lib/finance-notify'
import { AUTO_CHAT } from '@/lib/auto-notify'
import { createServiceClient } from '@/lib/crm'
import { ask, telegramHtml, type Turn } from '@/lib/telegram-assistant'
import { support, supportButton } from '@/lib/support'
import { tgCall, tgHtml, tgSendFile, tgText, userIdFromLinkToken } from '@/lib/telegram'
import { INCOME, income, incomeButton } from '@/lib/telegram-income'
import { BL_CMD, bareRequest, billOfLading, blButton, containersIn, download, isProvided, isXlsx, parseProvided, parseTicket, provided, providedButton, requestList, tracking, waybillButton } from '@/lib/telegram-carrier'

export const maxDuration = 300

type TgFile = { file_id: string; mime_type?: string; file_name?: string }
type TgMessage = {
  message_id: number
  date: number
  chat: { id: number; type: string; title?: string }
  from?: { id: number; is_bot?: boolean; first_name?: string; last_name?: string }
  text?: string
  caption?: string
  media_group_id?: string
  photo?: TgFile[]
  document?: TgFile
  video?: TgFile
  voice?: TgFile
  audio?: TgFile
  reply_to_message?: { message_id: number; date: number; from?: { id: number }; text?: string; caption?: string; media_group_id?: string; photo?: TgFile[]; document?: TgFile }
}

// The assistant remembers the last 10 turns of the last 2 hours; "/new" starts over.
const TALK_MS = 2 * 60 * 60 * 1000
const NEW_TALK = /^(\/new|новый разговор|забудь)/i

// Staff groups (/income works there). Telegram changes the id when a group becomes a supergroup.
const STAFF_GROUPS = [FINOP_CHAT]
const DRAFT_CMD = /^\/draft(@\w+)?(?![\p{L}\p{N}_])/iu
// In groups the assistant answers only the director — in any group, carrier groups included (his call:
// carriers then see the answer). ponytail: hardcoded Telegram id (Нуржан); a profile flag if it's ever more than one person.
const DIRECTOR = 72964163
// «Бот, разбери этот снимок» (reply to a photo, or a photo with that caption): the director and Димаш, any chat.
const TICKET_READERS = [DIRECTOR, 2083571615]
// Only an explicit "parse/read this" (or the bare call word) reads it as a weighbridge ticket; any other question
// about the photo goes to the assistant together with the image.
const PARSE_ASK = /разбер|разбор|распозна|прочитай|\b(parse|read|scan|extract)\b/i
const TRACK_CMD = /tracking|трек|слежен|status|статус/i
// Private chat: only at the start, so «какой статус у …» still goes to the assistant.
const DM_TRACK = /^\/?(track|tracking|трекинг|трек|слежение)(?![\p{L}\p{N}_])/iu
const docFile = (x?: { photo?: TgFile[]; document?: TgFile }) =>
  x?.photo?.at(-1) ?? (x?.document?.mime_type?.match(/^(image\/|application\/pdf)/) ? x.document : undefined)
// \b is ASCII-only in JS, hence the Unicode lookahead for «бот».
// In a group: "/ai …", "бот, …", "@sti_log_bot …" or (staff group only) a reply to the bot's own message.
const CALL = /^\/(ai|ии)(@\w+)?(?![\p{L}\p{N}_])|(^|\s)(бот|bot|@sti_log_bot)(?![\p{L}\p{N}_])[,:]?/iu

// Every Bot API call here goes through tgCall: it never throws (a dropped connection used to end the handler half-way,
// with the base written and the button not updated), tries once more and records a final failure with the method name.
const call = (method: string, body: object) => tgCall(method, body as { chat_id?: unknown; text?: string })

// Runs after the 200: the model can think for a minute, and Telegram would resend the update meanwhile.
async function answer(m: TgMessage, question: string, profile: { full_name: string | null; role: string; boss?: boolean }) {
  const db = createServiceClient()
  const chat = m.chat.id
  // In a group the answer hangs off the question, so it's clear whose it is.
  const replyTo = m.chat.type === 'private' ? {} : { reply_parameters: { message_id: m.message_id } }
  const wait = ((await call('sendMessage', { chat_id: chat, text: '🤔 Думаю…', ...replyTo })).result as { message_id?: number } | undefined)?.message_id
  const say = async (text: string) => {
    const [first, ...rest] = telegramHtml(text)
    await tgHtml(chat, first, wait)
    for (const part of rest) await tgHtml(chat, part)
  }
  try {
    const { data: past } = await db.from('telegram_assistant_turns').select('role, content')
      .eq('chat_id', chat).gte('created_at', new Date(Date.now() - TALK_MS).toISOString())
      .order('id', { ascending: false }).limit(10)
    const history = [...((past ?? []) as Turn[])].reverse()
    // A conversation has to start with the user's turn.
    while (history[0]?.role === 'assistant') history.shift()
    const file = docFile(m) ?? docFile(m.reply_to_message)
    const image = file ? await download(file).catch(e => { console.error('assistant image', e); return undefined }) : undefined
    const res = await ask(db, profile, [...history, { role: 'user', content: question }], image)
    await say(res.answer)
    await db.from('telegram_assistant_turns').insert([
      { chat_id: chat, role: 'user', content: question },
      { chat_id: chat, role: 'assistant', content: res.answer },
    ])
    // Telegram downloads a file by URL itself.
    for (const f of res.files) await ('url' in f ? call('sendDocument', { chat_id: chat, document: f.url, caption: f.name }) : tgSendFile(chat, f.name, f.bytes))
  } catch (e) {
    console.error('telegram assistant', e)
    await say('⚠️ Ассистент сейчас не ответил. Попробуйте ещё раз.')
  }
}

// The bot is public and the SQL runs past RLS, so only linked admins/managers get answers.
async function assistant(m: TgMessage, question: string) {
  const db = createServiceClient()
  const { data: profile } = await db.from('profiles').select('full_name, role').eq('telegram_id', m.from!.id).maybeSingle()
  if (!profile || !['admin', 'manager'].includes(profile.role)) {
    return tgText(m.chat.id, 'Ассистент доступен сотрудникам STI Logistics. Войдите в дашборд и нажмите «Привязать Telegram» в шапке сайта.')
  }
  if (!question) return tgText(m.chat.id, 'Задайте вопрос по базе — например, «бот, сколько контейнеров в пути?»')
  if (NEW_TALK.test(question)) {
    await db.from('telegram_assistant_turns').delete().eq('chat_id', m.chat.id)
    return tgText(m.chat.id, '🆕 Начали разговор заново — прошлые вопросы забыл.')
  }
  after(() => answer(m, question, { ...profile, boss: m.from!.id === DIRECTOR }))
}

// `/start <token>` from the dashboard's "link Telegram" button.
async function linkAccount(m: TgMessage, token: string) {
  const userId = userIdFromLinkToken(token)
  if (!userId) return tgText(m.chat.id, 'Ссылка устарела. Нажмите «Привязать Telegram» на сайте ещё раз.')
  const db = createServiceClient()
  // One Telegram account ↔ one profile: relinking moves it.
  await db.from('profiles').update({ telegram_id: null }).eq('telegram_id', m.from!.id)
  const { data } = await db.from('profiles').update({ telegram_id: m.from!.id }).eq('id', userId).select('full_name').single()
  return tgText(m.chat.id, data ? `Готово, Telegram привязан к аккаунту ${data.full_name ?? ''}. Можете задавать вопросы по базе.` : 'Не удалось привязать аккаунт.')
}

export async function POST(req: Request) {
  // Set via setWebhook's secret_token; without it anyone could post fake updates.
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET
  if (!secret || req.headers.get('x-telegram-bot-api-secret-token') !== secret) {
    return new Response('forbidden', { status: 403 })
  }

  const update = await req.json()
  const db = createServiceClient()

  // "Accepted" button under a request the bot posted to a carrier group.
  // Two steps so a stray tap confirms nothing: accept -> "Yes, confirm" / "Cancel", and only the same person can confirm.
  const cb: { id: string; data?: string; from: { id: number; first_name?: string; last_name?: string }; message?: { message_id: number; chat: { id: number } } } | undefined = update.callback_query
  // «Записать» / «Отмена» under an /income card.
  if (cb?.message && cb.data?.startsWith('inc:')) {
    await incomeButton({ ...cb, data: cb.data, message: cb.message })
    return Response.json({ ok: true })
  }
  // «Добро» under a released container card in «Растаможка»: Ерлан or Алтынай only.
  if (cb?.message && cb.data?.startsWith('rel:')) {
    await releaseOkButton({ ...cb, data: cb.data, message: cb.message })
    return Response.json({ ok: true })
  }
  // "Yes, confirm" / "Cancel" under a "container provided" card.
  if (cb?.message && cb.data?.startsWith('prov:')) {
    await providedButton({ ...cb, data: cb.data, message: cb.message })
    return Response.json({ ok: true })
  }
  // … and under a port waybill card.
  if (cb?.message && cb.data?.startsWith('wb:')) {
    await waybillButton({ ...cb, data: cb.data, message: cb.message })
    return Response.json({ ok: true })
  }
  // … and under a bill of lading card.
  if (cb?.message && cb.data?.startsWith('bl:')) {
    await blButton({ ...cb, data: cb.data, message: cb.message })
    return Response.json({ ok: true })
  }
  // «Да, отправить» / «Нет» under a support question: the author of the message only.
  if (cb?.message && cb.data?.startsWith('sup:')) {
    await supportButton({ ...cb, data: cb.data, message: cb.message })
    return Response.json({ ok: true })
  }
  // «Confirm» under a supplier's draft: our staff only, the first press wins.
  if (cb?.message && cb.data?.startsWith('draft')) {
    const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
    const { data: p } = await db.from('profiles').select('role').eq('telegram_id', cb.from.id).maybeSingle()
    const files = Number(cb.data.split(':')[1]) // "draft:5" under an album of 5
    const notice = cb.data === 'draft:done' ? 'Already confirmed' : !p || !['admin', 'manager'].includes(p.role) ? 'Only STI Logistics staff can confirm' : ''
    if (!notice) await call('editMessageText', { chat_id: cb.message.chat.id, message_id: cb.message.message_id, text: `📝 Draft${files ? ` (${files} files)` : ''} — ✅ confirmed by ${by}`,
      reply_markup: { inline_keyboard: [[{ text: `✅ Confirmed by ${by}`, callback_data: 'draft:done' }]] } })
    await call('answerCallbackQuery', { callback_query_id: cb.id, text: notice || 'Confirmed' })
    return Response.json({ ok: true })
  }
  if (cb?.message) {
    const at ={ chat_id: cb.message.chat.id, message_id: cb.message.message_id }
    const buttons = (...row: [string, string][]) => ({ inline_keyboard: [row.map(([text, callback_data]) => ({ text, callback_data }))] })
    const by = [cb.from.first_name, cb.from.last_name].filter(Boolean).join(' ')
    const { data: request } = await db.from('cargo_requests').select('id, carrier_accepted_at')
      .eq('carrier_chat_id', at.chat_id).eq('carrier_message_id', at.message_id).maybeSingle()
    let notice = ''
    if (!request) notice = 'Request not found'
    else if (request.carrier_accepted_at) notice = 'Already accepted'
    else if (cb.data === 'accept') {
      notice = 'Press “Yes, confirm” to accept'
      await call('editMessageReplyMarkup', { ...at, reply_markup: buttons(['✅ Yes, confirm', `confirm:${cb.from.id}`], ['✖ Cancel', 'cancel']) })
    } else if (cb.data === 'cancel') {
      await call('editMessageReplyMarkup', { ...at, reply_markup: buttons(['✅ Accepted', 'accept']) })
    } else if (cb.data === `confirm:${cb.from.id}`) {
      // `is null` makes it first-confirm-wins.
      await db.from('cargo_requests').update({ carrier_accepted_at: new Date().toISOString(), carrier_accepted_by: by })
        .eq('id', request.id).is('carrier_accepted_at', null)
      notice = 'Accepted, thank you!'
      await call('editMessageReplyMarkup', { ...at, reply_markup: buttons([`✅ Accepted by ${by}`, 'accept']) })
    } else notice = 'Only the person who pressed “Accepted” can confirm'
    await call('answerCallbackQuery', { callback_query_id: cb.id, text: notice })
    return Response.json({ ok: true })
  }

  const m: TgMessage | undefined = update.message
  if (!m?.from) return Response.json({ ok: true })
  const author = [m.from.first_name, m.from.last_name].filter(Boolean).join(' ')

  if (m.chat.type !== 'private') {
    // Archive of carrier-group chatter. Needs the bot's privacy mode off, otherwise only replies to the bot arrive.
    // Files are kept as Telegram file_id (largest photo size is last), not downloaded.
    await db.from('telegram_messages').upsert({
      chat_id: m.chat.id, message_id: m.message_id, from_id: m.from.id, from_name: author,
      text: m.text ?? m.caption ?? null,
      file_id: (m.photo?.at(-1) ?? m.document ?? m.video ?? m.voice ?? m.audio)?.file_id ?? null,
      reply_to_message_id: m.reply_to_message?.message_id ?? null,
      media_group_id: m.media_group_id ?? null,
      sent_at: new Date(m.date * 1000).toISOString(),
    }, { onConflict: 'chat_id,message_id', ignoreDuplicates: true })
  }

  // «Финансы» only receives notifications; without this its photos would be read as a supplier's.
  if (m.chat.id === FINANCE_CHAT) return Response.json({ ok: true })

  // Bill of lading in the private chat: admins / managers, any carrier's shipment. Same triggers as in a group:
  // "/BL" as the caption, as a reply to the file, or alone — then the files of the next 15 minutes are BLs.
  if (m.chat.type === 'private') {
    const own = m.text ?? m.caption ?? ''
    const file = docFile(m) ?? (BL_CMD.test(own) ? docFile(m.reply_to_message) : undefined)
    // Tracking from a carrier with no Telegram group: «трекинг» / «/track» as the text, the caption or a reply to the file.
    const track = DM_TRACK.test(own) ? docFile(m) ?? (isXlsx(m.document) ? m.document : undefined) ?? docFile(m.reply_to_message) ?? (isXlsx(m.reply_to_message?.document) ? m.reply_to_message!.document : undefined) : undefined
    if (DM_TRACK.test(own) && (track || containersIn(own).length)) {
      const { data: p } = await db.from('profiles').select('role').eq('telegram_id', m.from.id).maybeSingle()
      if (p && ['admin', 'manager'].includes(p.role)) {
        after(() => tracking(m.chat.id, m.message_id, own, track, true, true))
        return Response.json({ ok: true })
      }
    }
    if (BL_CMD.test(own) || file) {
      const { data: p } = await db.from('profiles').select('role').eq('telegram_id', m.from.id).maybeSingle()
      if (p && ['admin', 'manager'].includes(p.role)) {
        const at = { chat_id: m.chat.id, message_id: m.message_id, from_id: m.from.id, from_name: author, sent_at: new Date(m.date * 1000).toISOString() }
        if (!file) {
          // Private chats aren't archived: keep just the command, so the files that follow are recognised.
          await db.from('telegram_messages').upsert({ ...at, text: own }, { onConflict: 'chat_id,message_id', ignoreDuplicates: true })
          await tgText(m.chat.id, '📎 Пришлите коносаменты — PDF или фото (в течение 15 минут).')
          return Response.json({ ok: true })
        }
        const recentBl = BL_CMD.test(own) || BL_CMD.test(m.reply_to_message?.text ?? m.reply_to_message?.caption ?? '') ||
          !!(await db.from('telegram_messages').select('message_id').eq('chat_id', m.chat.id).eq('from_id', m.from.id)
            .ilike('text', '/bl%').lt('message_id', m.message_id)
            .gte('sent_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).limit(1).maybeSingle()).data
        if (recentBl) {
          after(() => billOfLading(m.chat.id, m.message_id, m.from!.id, file, true))
          return Response.json({ ok: true })
        }
      }
    }
  }

  // Photo/PDF reading on request: in a group it needs the call word, in the private chat any caption will do.
  if (TICKET_READERS.includes(m.from.id)) {
    const own = m.text ?? m.caption ?? ''
    const file = docFile(m) ?? docFile(m.reply_to_message)
    const ask = own.replace(CALL, ' ').trim()
    if (file && (m.chat.type === 'private' ? own.trim() : CALL.test(own)) && (!ask || PARSE_ASK.test(ask))) {
      const lang = /[а-яё]/i.test(ask || own) ? 'ru' : 'en'
      const r = m.reply_to_message
      after(async () => {
        // Seal and size are often typed next to the photo: its caption, and what its sender wrote just around it.
        const around = r && r.from && m.chat.type !== 'private'
          ? (await db.from('telegram_messages').select('text').eq('chat_id', m.chat.id).eq('from_id', r.from.id).not('text', 'is', null)
              .gte('sent_at', new Date((r.date - 600) * 1000).toISOString()).lte('sent_at', new Date((r.date + 300) * 1000).toISOString())
              .order('sent_at').limit(6)).data?.map(x => x.text) ?? []
          : []
        await parseTicket(m.chat.id, m.message_id, file, [ask, r?.caption, r?.text, ...around].filter(Boolean).join('\n'), lang)
      })
      return Response.json({ ok: true })
    }
  }

  // Carrier group: "request 0022 container provided …" as text, as a photo caption,
  // or a photo replying to that command. Photo reading takes a while, so after the 200.
  // «Авто перевозка» is our own: its photos are trucks, not a supplier's papers.
  // «Растаможка» is ours too (declarants): nothing there is a carrier's command or tracking. Its «Добро» button is handled above.
  if (m.chat.type !== 'private' && !STAFF_GROUPS.includes(m.chat.id) && m.chat.id !== AUTO_CHAT && m.chat.id !== RASTAMOZHKA_CHAT) {
    const own = m.text ?? m.caption ?? ''
    if (/^\/list(@sti_log_bot)?$/i.test(own.trim())) {
      after(() => requestList(m.chat.id, m.message_id))
      return Response.json({ ok: true })
    }
    // Draft from the supplier: "/draft" as the caption, as a reply to the file, or sent by the same person in the
    // last 15 minutes (then each following file is a draft). The bot answers with a «Confirm» button for our staff:
    // one per file, one for a whole album.
    const hasFile = !!(m.photo ?? m.document)
    const r = m.reply_to_message
    const target = hasFile ? m : DRAFT_CMD.test(own) && (r?.photo ?? r?.document) ? r : undefined
    if (target && (DRAFT_CMD.test(own) ||
        (await db.from('telegram_messages').select('message_id').eq('chat_id', m.chat.id).eq('from_id', m.from.id)
          .ilike('text', '/draft%').or(`message_id.lt.${m.message_id}${m.media_group_id ? `,media_group_id.eq.${m.media_group_id}` : ''}`)
          .gte('sent_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).limit(1).maybeSingle()).data)) {
      const card = (message_id: number, files = 0) => call('sendMessage', { chat_id: m.chat.id, text: `📝 Draft${files ? ` (${files} files)` : ''} — waiting for confirmation`,
        reply_parameters: { message_id }, reply_markup: { inline_keyboard: [[{ text: '✅ Confirm', callback_data: files ? `draft:${files}` : 'draft' }]] } })
      const group = target.media_group_id
      if (!group) await card(target.message_id)
      else after(async () => {
        // An album arrives as separate updates and the caption sits on any one of them (the last, for files), so the
        // parts that came before it were not drafts yet. Wait for all, then exactly one part answers: the captioned
        // one, or the first when "/draft" came as its own message.
        // ponytail: fixed 2 s wait; a part that arrives later is not counted in "(N files)".
        if (hasFile) await new Promise(done => setTimeout(done, 2000))
        const { data: parts } = await db.from('telegram_messages').select('message_id, text').eq('chat_id', m.chat.id).eq('media_group_id', group).order('message_id')
        if (!parts?.length) return void card(target.message_id)
        const one = parts.find(x => DRAFT_CMD.test(x.text ?? ''))?.message_id ?? parts[0].message_id
        if (!hasFile || m.message_id === one) await card(parts[0].message_id, parts.length)
      })
      return Response.json({ ok: true })
    }
    // A photo, or a PDF/image sent as a file (port waybills often come as PDF).
    const file = m.photo?.at(-1) ?? (m.document?.mime_type?.match(/^(image\/|application\/pdf)/) ? m.document : undefined)
    // Bill of lading: "/BL" as the caption, as a reply to the file, or sent by the same person in the last 15 minutes
    // (then each following file / album photo is a BL).
    const blFile = file ?? (BL_CMD.test(own) ? docFile(m.reply_to_message) : undefined)
    if (blFile && !isProvided(own, !!file)) {
      const recentBl = BL_CMD.test(own) || BL_CMD.test(m.reply_to_message?.text ?? m.reply_to_message?.caption ?? '') ||
        !!(await db.from('telegram_messages').select('message_id').eq('chat_id', m.chat.id).eq('from_id', m.from.id)
          .ilike('text', '/bl%').lt('message_id', m.message_id)
          .gte('sent_at', new Date(Date.now() - 15 * 60 * 1000).toISOString()).limit(1).maybeSingle()).data
      if (recentBl) {
        after(() => billOfLading(m.chat.id, m.message_id, m.from!.id, blFile))
        return Response.json({ ok: true })
      }
    }
    const cmd =isProvided(own, !!file) ? own : file ? (m.reply_to_message?.text ?? m.reply_to_message?.caption ?? '') : ''
    // Messages of one album, or a number and its photo, arrive as separate updates: wait until all are in the archive.
    const pause = () => new Promise(done => setTimeout(done, 2500))
    const album = async () => m.media_group_id
      ? (await db.from('telegram_messages').select('message_id, text, file_id').eq('chat_id', m.chat.id).eq('media_group_id', m.media_group_id).order('message_id')).data ?? []
      : []
    const others = (parts: Awaited<ReturnType<typeof album>>) => parts.filter(x => x.message_id !== m.message_id && x.file_id).map(x => ({ file_id: x.file_id as string }))
    // This person's message right before `before`, if it came in the last 5 minutes.
    const previous = async (before: number) => (await db.from('telegram_messages').select('text, file_id').eq('chat_id', m.chat.id).eq('from_id', m.from!.id)
      .lt('message_id', before).gte('sent_at', new Date(Date.now() - 5 * 60 * 1000).toISOString()).order('message_id', { ascending: false }).limit(1).maybeSingle()).data
    if (isProvided(cmd, !!file)) {
      if (!m.media_group_id) after(() => provided(m.chat.id, m.message_id, m.from!.id, cmd, file))
      else after(async () => {
        // An album is one document, read together: exactly one part answers — the captioned one, or the first.
        await pause()
        const parts = await album()
        const one = parts.find(x => isProvided(x.text ?? '', true))?.message_id ?? parts[0]?.message_id ?? m.message_id
        if (m.message_id === one) await provided(m.chat.id, m.message_id, m.from!.id, cmd, file, others(parts))
      })
      return Response.json({ ok: true })
    }
    // Only the request number ("0040", "#44"): its photo is the message it replies to or this person's message right
    // before it. A photo sent right after is taken by that photo's own update (below). No photo → the bot says what to send.
    // A number without "#" that is no request of this group ("3830" answering a question) is ordinary chat.
    if (!file && !isXlsx(m.document) && bareRequest(own) && (own.includes('#') ||
        (await db.from('cargo_requests').select('id').eq('request_number', parseProvided(own)!.number).eq('carrier_chat_id', m.chat.id).limit(1).maybeSingle()).data)) {
      after(async () => {
        const replied = docFile(m.reply_to_message)
        if (replied) return provided(m.chat.id, m.message_id, m.from!.id, own, replied)
        await pause()
        const { data: next } = await db.from('telegram_messages').select('message_id').eq('chat_id', m.chat.id).eq('from_id', m.from!.id)
          .gt('message_id', m.message_id).not('file_id', 'is', null).limit(1).maybeSingle()
        if (next) return
        // ponytail: one photo; if it was an album, only its last part is read.
        const prev = await previous(m.message_id)
        return provided(m.chat.id, m.message_id, m.from!.id, own, prev?.file_id && !prev.text ? { file_id: prev.file_id } : undefined)
      })
      return Response.json({ ok: true })
    }
    // Tracking: any other photo/PDF/Excel, or text naming several containers — read in the background, the bot
    // answers only if it really is a status list. With the command word («tracking», «статусы»…) one container is
    // enough and the bot always answers. A call to the bot («Бот, …») is a question, not a list.
    // ponytail: every photo in a carrier group costs one small-model read; gate by sender if that adds up.
    const sheet = isXlsx(m.document) ? m.document : undefined
    const names = containersIn(own).length
    const force = TRACK_CMD.test(own) && (!!file || !!sheet || names > 0)
    if (!CALL.test(own) && (file || sheet || names >= 2 || force)) after(async () => {
      // A photo with nothing written on it: the request number may be the caption of another photo of the same album,
      // or this person's message right before it ("0040", then the photo).
      if (file && !own.trim()) {
        await pause()
        const parts = await album()
        if (parts.some(x => isProvided(x.text ?? '', true))) return // the captioned part answers for the whole album
        const prev = await previous(parts[0]?.message_id ?? m.message_id)
        if (prev && !prev.file_id && bareRequest(prev.text ?? '')) {
          if (parts.length && parts[0].message_id !== m.message_id) return // one answer per album
          return provided(m.chat.id, m.message_id, m.from!.id, prev.text!, file, others(parts))
        }
      }
      return tracking(m.chat.id, m.message_id, own, file ?? sheet, force)
    })
  }
  // A photo with a caption is a question about the photo: the caption is its text.
  if (!m.text && m.caption && docFile(m)) m.text = m.caption
  if (!m.text) return Response.json({ ok: true })

  if (m.chat.type === 'private') {
    const start = m.text.match(/^\/start (\S+)$/)
    if (start) {
      await linkAccount(m, start[1])
    } else if (INCOME.test(m.text.trim())) {
      // The model reads the text, so it runs after the 200 like the assistant.
      after(() => income(m.chat.id, m.from!.id, m.text!.trim()))
    } else await assistant(m, m.text.trim())
  } else if (STAFF_GROUPS.includes(m.chat.id) && INCOME.test(m.text.trim())) {
    after(() => income(m.chat.id, m.from!.id, m.text!.trim(), m.message_id))
  } else if (m.from.id === DIRECTOR && (CALL.test(m.text) ||
    // In a carrier group a reply to the bot is usually a reply to a request it posted, not to an answer.
    (STAFF_GROUPS.includes(m.chat.id) && m.reply_to_message?.from?.id === Number(process.env.TELEGRAM_BOT_TOKEN?.split(':')[0])))) {
    // Shared memory per group: the conversation continues from the last answers in this chat.
    await assistant(m, m.text.replace(CALL, ' ').replace(/\s+/g, ' ').trim())
  } else if (!STAFF_GROUPS.includes(m.chat.id) && m.reply_to_message) {
    // Carrier group: keep replies to a request the bot posted there. Everything else in groups is ignored.
    // ponytail: text replies only; photos/files in the thread are not stored.
    const { data: request } = await db.from('cargo_requests').select('id, request_number, container_number, created_by')
      .eq('carrier_chat_id', m.chat.id).eq('carrier_message_id', m.reply_to_message.message_id).maybeSingle()
    if (request) {
      await db.from('cargo_request_replies').insert({
        request_id: request.id,
        author,
        text: m.text,
      })
      // The carrier's question must reach someone: the request's author in Telegram (no author with Telegram → every
      // admin). What our own people write in the thread is not echoed back.
      const { data: staff } = await db.from('profiles').select('id, role, telegram_id').not('telegram_id', 'is', null)
      if (staff && !staff.some(p => Number(p.telegram_id) === m.from!.id)) {
        const to = staff.filter(p => p.id === request.created_by)
        for (const p of to.length ? to : staff.filter(p => p.role === 'admin'))
          await tgText(Number(p.telegram_id), `💬 Перевозчик ответил по заявке #${String(request.request_number).padStart(4, '0')}${request.container_number ? ` (${request.container_number})` : ''}\n${author}: ${m.text}`)
      }
    } else after(() => support(m))
  } else after(() => support(m)) // nobody's command: maybe a complaint about the site or the bot
  return Response.json({ ok: true })
}
