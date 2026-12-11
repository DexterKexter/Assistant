// Customs and truck costs are closed for managers: what we paid for customs clearance and the truck is not their data.
const KEYS = new Set(['customs_cost', 'truck_cost'])
const CLOSED = /customs_(cost|grid|charges|extras|price|estimates|access)|truck_cost|agent_finance_summary/i

export const COSTS_CLOSED = 'Стоимость растаможки и авто менеджерам закрыта.'
export const hidesCosts = (role: string | null | undefined) => role === 'manager'

// For the AI assistants: refuse a query that names the closed data, and drop it from rows fetched with «select *».
export const asksCosts = (query: string) => CLOSED.test(query)
export const dropCosts = <T>(rows: T): T => JSON.parse(JSON.stringify(rows), (k, v) => (KEYS.has(k) ? undefined : v))
