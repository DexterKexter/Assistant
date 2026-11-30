// Customs grid cells are typed like on paper: «4300 + 500 + 600». The total is the sum of the parts.
export function parseParts(text: string): number[] | null {
  const parts = text.split('+').map(s => s.replace(/\s/g, '').replace(',', '.')).filter(Boolean).map(Number)
  return parts.length && parts.every(n => Number.isFinite(n) && n >= 0) ? parts : null
}
export const partsText = (parts: number[] | null) => (parts ?? []).join(' + ')
export const partsSum = (parts: number[] | null) => (parts ?? []).reduce((a, b) => a + b, 0)
