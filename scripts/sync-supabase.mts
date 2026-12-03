// One-off: make the new Supabase project (eu-central-1) a mirror of the old one (ap-southeast-2) — rows and files.
// Run: npx tsx --env-file=.env.local scripts/sync-supabase.mts          (dry run: prints what differs)
//      npx tsx --env-file=.env.local scripts/sync-supabase.mts --write  (applies)
// Needs OLD_SUPABASE_SERVICE_ROLE_KEY and NEW_SUPABASE_SERVICE_ROLE_KEY in .env.local.
// Before --write: user triggers on the new database are off and identity columns accept explicit values (done in SQL).
// ponytail: whole tables are read into memory and compared — fine at 2k shipments, page by updated_at if it grows.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const WRITE = process.argv.includes('--write')
const db = (ref: string, key?: string) => {
  if (!key) throw new Error(`no service role key for ${ref} in .env.local`)
  return createClient(`https://${ref}.supabase.co`, key, { auth: { persistSession: false } })
}
const OLD = db('xkrxmtjxicdiyawldeyp', process.env.OLD_SUPABASE_SERVICE_ROLE_KEY)
const NEW = db('wrmnnoznxiskbbcvzaow', process.env.NEW_SUPABASE_SERVICE_ROLE_KEY)

const PK: Record<string, string> = { loading_links: 'token', customs_access: 'email' }
const TABLES = ['account_types', 'accounts', 'cargo_request_attachments', 'cargo_request_items', 'cargo_request_replies', 'cargo_requests',
  'carriers', 'clients', 'conversation_members', 'conversations', 'crm_chats', 'crm_messages', 'crm_notifications', 'customs_access',
  'customs_extras', 'customs_grid', 'documents', 'loading_links', 'messages', 'notifications', 'prices', 'profiles', 'recipients',
  'reference_items', 'senders', 'shipment_comments', 'shipments', 'task_assignees', 'task_comments', 'tasks', 'telegram_assistant_turns',
  'telegram_carrier_drafts', 'telegram_income_drafts', 'telegram_messages', 'transactions']
const BUCKETS = ['shipment-docs', 'message-attachments', 'crm-media', 'intake-photos']
const MAX_DELETES = 20 // more rows than this missing from the old base = something is wrong, stop instead of deleting

type Row = Record<string, unknown>
async function all(c: SupabaseClient, table: string, pk: string): Promise<Row[]> {
  const rows: Row[] = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await c.from(table).select('*').order(pk).range(from, from + 499)
    if (error) throw new Error(`${table}: ${error.message}`)
    rows.push(...data)
    if (data.length < 500) return rows
  }
}

// Tables depend on each other (foreign keys): run every job, retry the failed ones until a pass fixes nothing.
async function settle(jobs: { name: string; run: () => Promise<void> }[]) {
  for (let left = jobs, errors: string[] = []; left.length; errors = []) {
    const failed: typeof jobs = []
    for (const j of left) try { await j.run() } catch (e) { failed.push(j); errors.push(`${j.name}: ${(e as Error).message}`) }
    if (failed.length === left.length) throw new Error(errors.join('\n'))
    left = failed
  }
}

const upserts: { name: string; run: () => Promise<void> }[] = [], deletes: typeof upserts = []
for (const table of TABLES) {
  const pk = PK[table] ?? 'id'
  const [o, n] = await Promise.all([all(OLD, table, pk), all(NEW, table, pk)])
  const have = new Map(n.map(r => [r[pk], JSON.stringify(r)]))
  const changed = o.filter(r => have.get(r[pk]) !== JSON.stringify(r))
  const oldKeys = new Set(o.map(r => r[pk]))
  const gone = n.map(r => r[pk]).filter(k => !oldKeys.has(k))
  if (changed.length || gone.length) console.log(`${table}: ${o.length} rows, ${changed.length} to copy, ${gone.length} to delete`)
  if (gone.length > MAX_DELETES) throw new Error(`${table}: ${gone.length} rows are not in the old base — refusing to delete`)
  if (changed.length) upserts.push({ name: table, run: async () => {
    for (let i = 0; i < changed.length; i += 100) {
      const { error } = await NEW.from(table).upsert(changed.slice(i, i + 100), { onConflict: pk })
      if (error) throw new Error(error.message)
    }
  } })
  if (gone.length) deletes.push({ name: table, run: async () => {
    const { error } = await NEW.from(table).delete().in(pk, gone)
    if (error) throw new Error(error.message)
  } })
}
if (WRITE) { await settle(upserts); await settle(deletes) }

async function ls(c: SupabaseClient, bucket: string, prefix = ''): Promise<string[]> {
  const out: string[] = []
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await c.storage.from(bucket).list(prefix, { limit: 1000, offset })
    if (error) throw new Error(`${bucket}/${prefix}: ${error.message}`)
    for (const f of data) f.id ? out.push(prefix + f.name) : out.push(...await ls(c, bucket, `${prefix}${f.name}/`))
    if (data.length < 1000) return out
  }
}
for (const bucket of BUCKETS) {
  const [o, n] = await Promise.all([ls(OLD, bucket), ls(NEW, bucket)])
  const missing = o.filter(p => !n.includes(p))
  console.log(`${bucket}: ${o.length} files, ${missing.length} to copy`)
  if (WRITE) for (const path of missing) {
    const { data, error } = await OLD.storage.from(bucket).download(path)
    if (error) throw new Error(`${bucket}/${path}: ${error.message}`)
    const up = await NEW.storage.from(bucket).upload(path, data, { contentType: data.type })
    if (up.error) throw new Error(`${bucket}/${path}: ${up.error.message}`)
  }
}
console.log(WRITE ? 'done' : 'dry run — nothing written')
