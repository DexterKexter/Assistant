import { test } from 'node:test'
import assert from 'node:assert/strict'
import { editedText, deletedText } from '../src/lib/finance-notify.ts'

const op = { type: 'income', date: '2026-11-28', counterparty: 'Ленар', client: null, account: 'Касса', amount: 10000, currency: 'USD',
  rate: '3.670000', account_amount: '36700.00', account_currency: 'AED', category: 'Оплата от клиента', description: 'x' }

test('edit lists only changed fields, before → after', () => {
  const t = editedText(op, { ...op, rate: 3.68, account_amount: 36800 }, 'Димаш')
  assert.match(t, /Операция изменена<\/b> — Димаш/)
  assert.match(t, /Курс: 3,67 → <b>3,68<\/b>/)
  assert.ok(!t.includes('Контрагент:'))
  assert.equal(editedText(op, { ...op, rate: 3.67 }, 'Д'), null) // same value, different type
})

test('delete names the operation', () => {
  assert.match(deletedText(op, 'Д'), /удалена<\/b> — Д\nПриход 28\.11\.2026 · Ленар · 36\s700 AED/u)
})
