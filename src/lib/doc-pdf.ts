// Browser-only: turns an on-screen document into an A4 PDF, one picture per page, without any package.
// ponytail: pages are JPEGs, so the text is not selectable; a real PDF renderer (headless Chrome) if that is ever needed.
const W = 794, H = 1123, M = 57 // A4 at 96 dpi, 15 mm margins
const SCALE = 2
const FONT = '.pdf-doc,.pdf-doc *{font-family:"Times New Roman",Times,serif!important}' // web fonts do not load inside an SVG picture

// Inline a picture as a small PNG: the page picture cannot load anything from the network.
async function inline(img: HTMLImageElement) {
  const bmp = await createImageBitmap(await (await fetch(img.src)).blob())
  const k = Math.min(1, 500 / Math.max(bmp.width, bmp.height))
  const cv = document.createElement('canvas')
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k)
  cv.getContext('2d')!.drawImage(bmp, 0, 0, cv.width, cv.height)
  img.src = cv.toDataURL('image/png')
  await img.decode()
}

// Where each page starts and ends, never through a paragraph or a table row; a heading stays with the text below it.
export type Unit = { top: number; bottom: number; newPage?: boolean; heading?: boolean }
export function paginate(units: Unit[], height: number): { top: number; bottom: number }[] {
  const pages: { top: number; bottom: number }[] = []
  let cur: Unit[] = []
  const close = () => { if (cur.length) pages.push({ top: cur[0].top, bottom: Math.max(...cur.map(u => u.bottom)) }); cur = [] }
  for (const u of units) {
    if (u.newPage) close()
    if (cur.length && u.bottom - cur[0].top > height) {
      let carry: Unit[] = []
      while (cur.length > 1 && cur[cur.length - 1].heading) carry = [cur.pop()!, ...carry]
      close()
      cur = carry
    }
    cur.push(u)
  }
  close()
  return pages
}

function unitsOf(doc: HTMLElement): Unit[] {
  const zero = doc.getBoundingClientRect().top
  const out: Unit[] = []
  const walk = (el: HTMLElement, newPage = false) => {
    const kids = [...el.children] as HTMLElement[]
    if (el.classList.contains('break-before-page') || ['TABLE', 'TBODY'].includes(el.tagName)) {
      const top = el.getBoundingClientRect().top - zero
      const from = out.length
      kids.forEach((k, i) => walk(k, i === 0 && (newPage || el.classList.contains('break-before-page'))))
      if (out[from]) out[from].top = top // keep the block's own padding on the page
      return
    }
    // A stamp hangs below its line: the page must not cut it.
    const bottoms = [el, ...el.querySelectorAll('img')].map(x => x.getBoundingClientRect().bottom - zero)
    out.push({ top: el.getBoundingClientRect().top - zero, bottom: Math.max(...bottoms), newPage, heading: /^H\d$/.test(el.tagName) })
  }
  ;([...doc.children] as HTMLElement[]).forEach(k => walk(k))
  return out
}

function css() {
  const out: string[] = []
  for (const s of document.styleSheets) {
    try { for (const r of s.cssRules) if (!(r instanceof CSSFontFaceRule)) out.push(r.cssText) } catch {} // another site's stylesheet cannot be read
  }
  return out.join('\n') + FONT
}

// A minimal PDF: one full-page JPEG per page.
// `mark`: a comment line right after the header, invisible on the page, readable in the file's bytes.
export function jpegsToPdf(jpegs: Uint8Array<ArrayBuffer>[], w: number, h: number, mark?: string): Blob {
  const enc = new TextEncoder()
  const parts: Uint8Array<ArrayBuffer>[] = []
  const offsets: number[] = []
  let size = 0
  const put = (x: string | Uint8Array<ArrayBuffer>) => { const b = typeof x === 'string' ? enc.encode(x) : x; parts.push(b); size += b.length }
  const obj = (n: number, write: () => void) => { offsets[n] = size; put(`${n} 0 obj\n`); write(); put('\nendobj\n') }
  put('%PDF-1.4\n')
  if (mark) put(`%${mark}\n`)
  obj(1, () => put('<</Type/Catalog/Pages 2 0 R>>'))
  obj(2, () => put(`<</Type/Pages/Count ${jpegs.length}/Kids[${jpegs.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`))
  jpegs.forEach((j, i) => {
    const n = 3 + i * 3, draw = 'q 595.28 0 0 841.89 0 0 cm /I Do Q'
    obj(n, () => put(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595.28 841.89]/Resources<</XObject<</I ${n + 2} 0 R>>>>/Contents ${n + 1} 0 R>>`))
    obj(n + 1, () => put(`<</Length ${draw.length}>>stream\n${draw}\nendstream`))
    obj(n + 2, () => {
      put(`<</Type/XObject/Subtype/Image/Width ${w}/Height ${h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>stream\n`)
      put(j); put('\nendstream')
    })
  })
  const xref = size, total = 3 + jpegs.length * 3
  put(`xref\n0 ${total}\n0000000000 65535 f \n${offsets.slice(1).map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`)
  put(`trailer\n<</Size ${total}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`)
  return new Blob(parts, { type: 'application/pdf' })
}

export async function elementToPdf(el: HTMLElement, mark?: string): Promise<Blob> {
  const host = document.createElement('div')
  host.style.cssText = `position:fixed;left:-9999px;top:0;width:${W - M * 2}px`
  const font = document.createElement('style'); font.textContent = FONT
  const doc = el.cloneNode(true) as HTMLElement
  doc.removeAttribute('id'); doc.classList.add('pdf-doc')
  doc.style.cssText = 'padding:0;box-shadow:none;border-radius:0;background:#fff'
  host.append(font, doc); document.body.append(host)
  try {
    await Promise.all([...doc.querySelectorAll('img')].map(inline))
    const pages = paginate(unitsOf(doc), H - M * 2)
    const html = new XMLSerializer().serializeToString(doc)
    const sheet = document.createElement('style'); sheet.textContent = css()
    const style = new XMLSerializer().serializeToString(sheet)
    const jpegs: Uint8Array<ArrayBuffer>[] = []
    for (const p of pages) {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * SCALE}" height="${H * SCALE}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml">${style}<div style="position:absolute;left:${M}px;top:${M}px;width:${W - M * 2}px;height:${Math.ceil(p.bottom - p.top) + 2}px;overflow:hidden"><div style="position:absolute;left:0;right:0;top:${-p.top}px">${html}</div></div></div></foreignObject></svg>`
      const img = new Image()
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
      await img.decode()
      const cv = document.createElement('canvas'); cv.width = W * SCALE; cv.height = H * SCALE
      const g = cv.getContext('2d')!
      g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height)
      const blob = await new Promise<Blob | null>(r => cv.toBlob(r, 'image/jpeg', 0.85))
      if (!blob) throw new Error('страница не нарисовалась')
      jpegs.push(new Uint8Array(await blob.arrayBuffer()))
    }
    if (!jpegs.length) throw new Error('договор пустой')
    return jpegsToPdf(jpegs, W * SCALE, H * SCALE, mark)
  } finally { host.remove() }
}
