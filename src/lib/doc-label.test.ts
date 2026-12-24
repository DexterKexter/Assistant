// Run: npx tsx src/lib/doc-label.test.ts
import assert from 'node:assert/strict'
import { docFileName, docKind, docLabels } from './doc-label'
import { hasInvoice, packingNeeds } from './packing-status'

const f = 'https://x/storage/v1/object/public/shipment-docs/id/'
// The type is the tag we wrote after the time, not a word in the uploader's own file name.
assert.equal(docKind(f + 'files/1733300000000_excel_Packing_invoice_final.xlsx'), 'excel')
assert.equal(docKind(f + 'files/1733300000000_other_price_list_2026.pdf'), undefined)
assert.equal(docKind(f + 'files/1733300000000_invoice_Invoice.pdf'), 'invoice')
assert.equal(docKind(f + 'declaration/1733300000000_my_invoice_.pdf'), 'customs')
assert.equal(docKind(f + 'release/1733300000000_doc.pdf'), 'release')
assert.equal(docKind('https://x/shipment-docs/bl/1796559961872_bl_90313.pdf'), 'bl')
assert.equal(docKind(f + 'photos/1796559961872_waybill_MSKU1.jpg?t=1'), 'waybill')
assert.equal(docKind(f + 'loading/1733300000000_0_old_invoice_.pdf'), 'list') // the old link's sheet file
// The old client link stored the file from its «Инвойс» field as <time>_invoice_<n>_<name>: a client's paper, never the invoice.
const client = f + 'files/1798017194876_invoice_0_MEDU8740496.xls', ours = f + 'files/1798030937334_invoice_MEDU8740496.pdf'
assert.equal(docKind(client), 'client')
assert.deepEqual(docLabels([client, ours, f + 'files/1_excel_a.xlsx', f + 'files/2_list_b.xlsx', f + 'old.pdf']), ['Файл клиента', 'Инвойс', 'Упаковочный лист 1', 'Упаковочный лист 2', 'Документ 5'])
assert.equal(docFileName(ours), 'MEDU8740496.pdf')
assert.equal(docKind(f + 'files/1800000000000_invoice_1_final.pdf'), 'invoice') // a staff file named «1_final.pdf», after the old link was gone

assert.equal(hasInvoice({ invoice_at: '2026-12-23', excel_files: [client] }), false) // the link set the mark for the client's file
assert.equal(hasInvoice({ invoice_at: '2026-12-23', excel_files: [client, ours] }), true)
assert.equal(hasInvoice({ invoice_at: '2026-12-23' }), true) // ticked by hand, no file
assert.equal(hasInvoice({ invoice_at: null, excel_files: [ours] }), false)
assert.equal(packingNeeds({ invoice_at: '2026-12-23', excel_files: [client] }, [{ submitted_at: '2026-12-23', expires_at: '2027-01-01' }]).done, false)
console.log('ok')
