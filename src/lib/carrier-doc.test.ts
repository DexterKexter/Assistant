// Run: npx tsx src/lib/carrier-doc.test.ts
import assert from 'node:assert/strict'
import { borderEn, carrierCaption, carrierPaper } from './carrier-doc'

const f = 'https://x/storage/v1/object/public/shipment-docs/id/files/'
// The invoice and the loading sheet are different papers; the old client «invoice» file and other papers are not for the carrier.
assert.equal(carrierPaper(f + '1798030937334_invoice_MEDU8740496.pdf'), 'Invoice')
assert.equal(carrierPaper(f + '1798030937334_list_sheet.jpg'), 'Packing List')
assert.equal(carrierPaper(f + '1798030937334_excel_sheet.xlsx'), 'Packing List')
assert.equal(carrierPaper(f + '1798017194876_invoice_0_MEDU8740496.xls'), undefined)
assert.equal(carrierPaper(f + '1798017194876_bl_1.pdf'), undefined)

// English only: a known border by its Latin name, an unknown one left out — never Cyrillic.
assert.equal(borderEn('Конысбаев'), 'Konysbayev')
assert.equal(borderEn('Турк/Узб'), '')
assert.equal(borderEn(null), '')

const s = { container_number: 'MEDU8740496', container_type: 'Возвратный', destination_station: 'Конысбаев' }
assert.deepEqual(carrierCaption(s, 'Invoice', false), { name: 'Invoice MEDU8740496', caption: '📦 Invoice MEDU8740496\nCOC · Border: Konysbayev' })
const up = carrierCaption({ ...s, destination_station: 'Турк/Узб', for_sale: true }, 'Packing List', true)
assert.equal(up.name, 'Packing List MEDU8740496 UPDATED')
assert.equal(up.caption, '🔄 UPDATED Packing List MEDU8740496\n⚠️ The previous packing list is no longer valid — please use this one.\nSOC')
assert.equal(carrierCaption({ container_number: null, container_type: 'Малшы' }, 'Invoice', false).caption, '📦 Invoice')
console.log('carrier-doc ok')
