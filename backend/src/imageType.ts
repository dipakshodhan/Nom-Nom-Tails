import { open, unlink } from 'node:fs/promises'

/**
 * The real type of an uploaded image, read from its first bytes. The browser's file name and
 * content type are only claims, so an upload is kept only when its bytes are a real JPG, PNG,
 * WEBP, AVIF or GIF, and it is saved with that type's extension (never one the uploader picked).
 * This stops a file like page.html from being stored and served from the API as a web page.
 */
export type ImageExt = '.jpg' | '.png' | '.webp' | '.avif' | '.gif'

export function sniffImage(head: Buffer): ImageExt | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return '.jpg'
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return '.png'
  if (head.length >= 6 && /^GIF8[79]a$/.test(head.subarray(0, 6).toString('latin1'))) return '.gif'
  if (head.length >= 12 && head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return '.webp'
  // ISO media file whose major or compatible brands include AVIF.
  if (head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') {
    const size = Math.min(head.readUInt32BE(0), head.length)
    const brands = head.subarray(8, Math.max(12, size)).toString('latin1')
    if (/avi[fs]/.test(brands)) return '.avif'
  }
  return null
}

/** Reads the start of a saved upload; deletes it and returns null when it isn't a real image. */
export async function checkUploadedImage(file: string): Promise<ImageExt | null> {
  const fh = await open(file, 'r')
  const head = Buffer.alloc(64)
  let n = 0
  try {
    n = (await fh.read(head, 0, 64, 0)).bytesRead
  } finally {
    await fh.close()
  }
  const ext = sniffImage(head.subarray(0, n))
  if (!ext) await unlink(file).catch(() => {})
  return ext
}
