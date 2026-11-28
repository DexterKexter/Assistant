import { generateText, Output } from 'ai'
import { z } from 'zod'
import { openrouter } from '@/lib/agent-tools'
import { createServiceClient } from '@/lib/crm'
import { tg } from '@/lib/telegram'
import { incomeCard, resolveIncome, type IncomeDraft, type ParsedIncome } from '@/lib/income'

// `/income <text>` (or a message starting with «приход»): the model only reads the text into fields;
// resolveIncome checks them against the real accounts, and nothing is saved until the author presses «Записать».

const MODEL = 'anthropic/claude-sonnet-5.5'
export const INCOME = /^(\/income(@\w+)?|приход)(?![\p{L}\p{N}_])[\s,:.-]*/iu
const HELP = [
  '💰 <b>Приход</b> — напишите одним сообщением: от кого, на какой счёт, сумма и валюта, курс если валюта другая.',
  '',
  'Пример: <code>/income Василий Москва, касса Шарджа, 7000 USD по курсу 3.66</code>',
].join('\n')

const schema = z.object({
  counterparty: z.string().nullable().describe('Кто заплатил: имя клиента или компании, как написано'),
  account: z.string().nullable().describe('Счёт или касса, куда пришли деньги — одно из названий списка счетов, если похоже'),
  amount: z.number().nullable().describe('Сумма, которую заплатил контрагент'),
  currency: z.string().nullable().describe('ISO-код валюты этой суммы: USD, AED, KZT, RUB, CNY, EUR. «доллар/$» = USD, «дирхам» = AED, «тенге/тг/₸» = KZT, «рубль/₽» = RUB'),
  rate: z.number().nullable().describe('Курс: сколько единиц валюты счёта за 1 единицу валюты суммы, если указан'),
  accountAmount: z.number().nullable().describe('Сумма в валюте счёта, если она написана отдельно (например «и 26000»)'),
})

export async function parseIncome(text: string, accounts: { name: string; currency: string }[]): Promise<ParsedIncome> {
  const { output } = await generateText({
    model: openrouter.chat(MODEL),
    output: Output.object({ schema }),
    system: 'Разбери запись о поступлении денег в поля. Ничего не придумывай: чего нет в тексте — null.\n' +
      `Счета компании: ${accounts.map(a => `${a.name} (${a.currency})`).join('; ') || 'нет'}`,
    prompt: text,
  })
  return output
}

const buttons = (id: string) => ({ inline_keyboard: [[{ text: '✅ Записать', callback_data: `inc:ok:${id}` }, { text: '✖ Отмена', callback_data: `inc:no:${id}` }]] })

// Private chat or a staff group (FinOp); the caller already knows the text is an income command.
// In a group `replyTo` hangs the answer off the command, so it is clear whose receipt it is.
export async function income(chatId: number, telegramId: number, text: string, replyTo?: number) {
  const reply = replyTo ? { reply_parameters: { message_id: replyTo } } : {}
  const say = (t: string) => tg('sendMessage', { chat_id: chatId, text: t, ...reply })
  const db = createServiceClient()
  const { data: profile } = await db.from('profiles').select('id, role').eq('telegram_id', telegramId).maybeSingle()
  if (!profile || !['admin', 'manager', 'accountant'].includes(profile.role)) return say('Приходы записывают сотрудники STI Logistics. Привяжите Telegram в профиле на сайте.')
  const body = text.replace(INCOME, '').trim()
  if (!body) return tg('sendMessage', { chat_id: chatId, text: HELP, parse_mode: 'HTML', ...reply })

  await tg('sendChatAction', { chat_id: chatId, action: 'typing' })
  const { data: accounts } = await db.from('accounts').select('id, name, currency').is('archived_at', null).order('name')
  let parsed: ParsedIncome
  try {
    parsed = await parseIncome(body, accounts ?? [])
  } catch (e) {
    console.error('income parse', e)
    return say('⚠️ Не получилось разобрать запись. Попробуйте ещё раз.')
  }
  const r = resolveIncome(parsed, accounts ?? [])
  if ('error' in r) return say(`⚠️ ${r.error}`)

  // Link to a client when the name matches exactly one.
  const { data: clients } = await db.from('clients').select('id').ilike('name', r.draft.counterparty).limit(2)
  const clientId = clients?.length === 1 ? clients[0].id : null
  const { data: draft, error } = await db.from('telegram_income_drafts')
    .insert({ telegram_id: telegramId, data: { ...r.draft, clientId, profileId: profile.id, text: body } }).select('id').single()
  if (error || !draft) return say('⚠️ Не удалось сохранить черновик. Попробуйте ещё раз.')
  return tg('sendMessage', { chat_id: chatId, text: incomeCard(r.draft, !!clientId), parse_mode: 'HTML', reply_markup: buttons(draft.id), ...reply })
}

// «Записать» / «Отмена» under the card. Only the author can press them; a draft is used once.
export async function incomeButton(cb: { id: string; data: string; from: { id: number }; message: { message_id: number; chat: { id: number }; text?: string } }) {
  const db = createServiceClient()
  const [, action, id] = cb.data.split(':')
  const at = { chat_id: cb.message.chat.id, message_id: cb.message.message_id }
  const done = (notice: string, footer: string) => Promise.all([
    tg('answerCallbackQuery', { callback_query_id: cb.id, text: notice }),
    tg('editMessageReplyMarkup', { ...at, reply_markup: { inline_keyboard: [[{ text: footer, callback_data: 'inc:done' }]] } }),
  ])
  if (action === 'done') return tg('answerCallbackQuery', { callback_query_id: cb.id })

  // Deleting first makes a double tap save nothing twice.
  const { data: draft } = await db.from('telegram_income_drafts').delete().eq('id', id).eq('telegram_id', cb.from.id).select('data').maybeSingle()
  if (!draft) return tg('answerCallbackQuery', { callback_query_id: cb.id, text: 'Черновик уже обработан' })
  if (action === 'no') return done('Отменено', '✖ Отменено')

  const d = draft.data as IncomeDraft & { clientId: string | null; profileId: string; text: string }
  const { error } = await db.from('transactions').insert({
    type: 'income', category: 'Оплата от клиента', date: new Date().toISOString().slice(0, 10),
    amount: d.amount, currency: d.currency, rate: d.rate, account_id: d.accountId, account_amount: d.accountAmount,
    counterparty: d.counterparty, client_id: d.clientId, description: d.text, created_by: d.profileId, source: 'telegram',
  })
  if (error) {
    console.error('income insert', error)
    return done('Не удалось записать', '⚠️ Не записано — отправьте заново')
  }
  return done('Записано', '✅ Записано')
}
