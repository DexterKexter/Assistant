// Run: npx tsx src/lib/whatsapp-template.test.ts
import assert from 'node:assert/strict'
import { TEMPLATES, compileTemplate, fillTemplate, templatePayload } from './whatsapp-template'

// Every template compiles (unknown {field} throws) and doesn't start or end with a field (Meta rejects that).
for (const t of TEMPLATES) {
  const { body } = compileTemplate(t.text)
  assert.ok(!/^\{\{|\}\}$/.test(body.trim()), t.name)
}

const p = templatePayload('request_created_v2')
assert.equal(p.category, 'UTILITY')
const { body, fields } = compileTemplate(TEMPLATES.find(t => t.name === 'request_created_v2')!.text)
assert.deepEqual(fields, ['loading_date', 'container_kind', 'route'])
assert.equal(fillTemplate(body, ['05.12.2026', '40 футов, Выкупной', 'Дубай → Алматы']),
  '📝 *Заявка на перевозку оформлена*\n\nЗдравствуйте!\n\n📅 Дата загрузки: *05.12.2026*\n📦 Контейнер: *40 футов, Выкупной*\n🗺 Маршрут: *Дубай → Алматы*\n\nМы сообщим, когда начнётся загрузка 🚛')
const c = compileTemplate(TEMPLATES.find(t => t.name === 'container_provided_v2')!.text)
assert.deepEqual(c.fields, ['container', 'route'])
const pl = compileTemplate(TEMPLATES.find(t => t.name === 'packing_list_request_v2')!.text)
assert.deepEqual(pl.fields, ['container', 'link'])
console.log('ok')
