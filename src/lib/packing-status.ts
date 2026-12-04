// Where a packing list stands: the client got a link → sent the list → the declarant made the declaration.
export type PackingKey = 'wait' | 'expired' | 'received' | 'declared'
export const PACKING: Record<PackingKey, string> = {
  wait: 'Ждём клиента', expired: 'Ссылка истекла', received: 'Получен', declared: 'Декларация готова',
}

export function packingStatus(l: { submitted_at: string | null; expires_at: string; declaration_at?: string | null }, now = Date.now()): PackingKey {
  if (l.submitted_at) return l.declaration_at ? 'declared' : 'received'
  return Date.parse(l.expires_at) < now ? 'expired' : 'wait'
}
