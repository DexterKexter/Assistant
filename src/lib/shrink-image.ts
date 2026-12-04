// Phone photos are 5–12 MB; the server refuses bodies that large (413). In the browser a photo is redrawn at most
// 1800 px on the long side as JPEG — still sharp enough to read a packing list, and well under a megabyte or two.
// PDFs, Excel and small images pass through untouched; if the browser can't decode the file it goes as it is.
const MAX_SIDE = 1800
const KEEP_BELOW = 1024 * 1024

export async function shrinkImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif' || file.size <= KEEP_BELOW) return file
  try {
    const bitmap = await createImageBitmap(file)
    const k = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bitmap.width * k); canvas.height = Math.round(bitmap.height * k)
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>(r => canvas.toBlob(r, 'image/jpeg', 0.82))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}

export const shrinkAll = (files: File[]) => Promise.all(files.map(shrinkImage))
