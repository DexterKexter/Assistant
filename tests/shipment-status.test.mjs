import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getShipmentStatus } from '../src/types/database.ts'

test('status follows the latest filled stage, export and customs included', () => {
  const s = (o) => getShipmentStatus({ loading_date: null, export_date: null, departure_date: null, arrival_date: null, customs_date: null, delivery_date: null, is_completed: false, ...o }).label
  assert.equal(s({}), 'Загрузка')
  assert.equal(s({ departure_date: '2026-11-26' }), 'Экспорт')
  assert.equal(s({ export_date: '2026-11-28' }), 'Порт')
  assert.equal(s({ departure_date: '2026-11-26', export_date: '2026-11-28', port: 'Бандар-Аббас' }), 'Бандар-Аббас')
  assert.equal(s({ export_date: '2026-11-28', via_date: '2026-12-01', via: 'Амирабад' }), 'Амирабад')
  assert.equal(s({ arrival_date: '2026-12-05' }), 'На границе')
  assert.equal(s({ arrival_date: '2026-12-05', customs_date: '2026-12-06' }), 'Таможня')
  assert.equal(s({ customs_date: '2026-12-06', delivery_date: '2026-12-08' }), 'Доставлен')
})
