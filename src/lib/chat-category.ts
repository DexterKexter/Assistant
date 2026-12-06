// Shared by the server (classifier) and the CRM UI. No server-only imports here.
export const CHAT_CATEGORIES = {
  lead: { label: 'Новая перевозка', tone: 'green' },
  status: { label: 'Вопрос по статусу', tone: 'indigo' },
  partner: { label: 'Партнёр', tone: 'blue' },
  spam: { label: 'Не по теме', tone: 'gray' },
  other: { label: 'Другое', tone: 'gray' },
} as const
export type ChatCategory = keyof typeof CHAT_CATEGORIES

// The model's reply is untrusted text: accept only a known category and a short summary.
export function parseClassification(raw: string): { category: ChatCategory; summary: string } | null {
  try {
    const json = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1))
    if (!(json.category in CHAT_CATEGORIES)) return null
    return { category: json.category, summary: String(json.summary ?? '').trim().slice(0, 300) }
  } catch {
    return null
  }
}
