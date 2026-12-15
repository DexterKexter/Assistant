// Browser-only: an on-screen document as a Word file, without any package.
// ponytail: Word-flavoured HTML saved as .doc (Word, Pages and Google Docs open it); a real .docx builder if that is ever not enough.
const PROPS = ['text-align', 'font-weight', 'font-style', 'font-size', 'text-indent', 'text-decoration-line', 'margin-top', 'margin-bottom',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-collapse', 'vertical-align']

export function elementToWord(el: HTMLElement) {
  const copy = el.cloneNode(true) as HTMLElement
  const src = [el, ...el.querySelectorAll<HTMLElement>('*')], dst = [copy, ...copy.querySelectorAll<HTMLElement>('*')]
  src.forEach((s, i) => {
    const cs = getComputedStyle(s), d = dst[i]
    // Word knows no positioning: the stamp and signature over the line stay on the PDF only.
    if (cs.position === 'absolute') return d.remove()
    d.removeAttribute('class'); d.removeAttribute('id')
    d.setAttribute('style', PROPS.map(p => `${p}:${cs.getPropertyValue(p).replace(/^start$/, 'left')}`).join(';') + (cs.breakBefore === 'page' ? ';page-break-before:always' : '') + (s.tagName === 'TABLE' ? ';width:100%' : ''))
    if (cs.display === 'inline-block') d.append(' ') // labels like «Поставщик:» keep a gap before the value
    if (cs.whiteSpace.startsWith('pre')) d.innerHTML = d.innerHTML.replace(/\n/g, '<br>')
    // Word knows no flex or grid either: side by side becomes a one-row table, the last cell pushed right.
    if (/flex|grid/.test(cs.display) && d.children.length > 1) {
      const t = document.createElement('table'), tr = t.insertRow()
      t.setAttribute('style', d.getAttribute('style') + ';width:100%;border-collapse:collapse')
      const kids = [...d.childNodes].filter(n => n.nodeType === 1 || n.textContent?.trim())
      kids.forEach((n, j) => {
        const td = tr.insertCell()
        td.setAttribute('style', `vertical-align:top;padding:0;${cs.display.includes('grid') ? `width:${100 / kids.length}%;` : ''}${j === kids.length - 1 && j > 0 && cs.justifyContent === 'space-between' ? 'text-align:right' : ''}`)
        td.append(n)
      })
      d.replaceWith(t)
    }
  })
  copy.setAttribute('style', '')
  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8">
<style>@page WordSection1{size:595.3pt 841.9pt;margin:42.5pt}div.WordSection1{page:WordSection1}body,p,td,th,h2,h3,h4{font-family:"Times New Roman",serif}p{margin:0}table{border-collapse:collapse}</style></head>
<body><div class="WordSection1">${copy.outerHTML}</div></body></html>`
  return new Blob(['﻿', html], { type: 'application/msword' })
}
