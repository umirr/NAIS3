import {
  normalizeImageMetadata,
  type NaiMetadataParams,
  type LocalMetadataParams
} from '@shared/image-metadata'
import type { ImageMetadata } from '@shared/types'

const utf8 = new TextDecoder()
const latin = new TextDecoder('iso-8859-1')
async function decompress(bytes: Uint8Array, format: 'deflate' | 'gzip'): Promise<string> {
  const stream = new Blob([new Uint8Array(bytes).buffer])
    .stream()
    .pipeThrough(new DecompressionStream(format))
  const reader = stream.getReader()
  let text = '',
    size = 0
  const decoder = new TextDecoder()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.length
      if (size > 4 * 1024 * 1024) throw new Error('Image metadata exceeds supported size')
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  } finally {
    await reader.cancel()
  }
}

export async function mobilePngMetadata(
  bytes: Uint8Array,
  stealth?: () => Promise<Uint8Array | null>
): Promise<ImageMetadata | null> {
  if (bytes.length < 8 || ![137, 80, 78, 71, 13, 10, 26, 10].every((n, i) => bytes[i] === n))
    return null
  const text: Record<string, string> = {}
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const size = view.getUint32(offset)
    if (size > bytes.length - offset - 12) break
    const type = latin.decode(bytes.subarray(offset + 4, offset + 8))
    const data = bytes.subarray(offset + 8, offset + 8 + size)
    if (['tEXt', 'zTXt', 'iTXt'].includes(type) && size <= 4 * 1024 * 1024) {
      const zero = data.indexOf(0)
      if (zero >= 0) {
        const key = latin.decode(data.subarray(0, zero))
        try {
          if (type === 'tEXt') text[key] = latin.decode(data.subarray(zero + 1))
          else if (type === 'zTXt' && data[zero + 1] === 0)
            text[key] = await decompress(data.subarray(zero + 2), 'deflate')
          else if (type === 'iTXt') {
            const languageEnd = data.indexOf(0, zero + 3)
            const translatedEnd = languageEnd < 0 ? -1 : data.indexOf(0, languageEnd + 1)
            if (translatedEnd >= 0 && data[zero + 2] === 0)
              text[key] =
                data[zero + 1] === 1
                  ? await decompress(data.subarray(translatedEnd + 1), 'deflate')
                  : utf8.decode(data.subarray(translatedEnd + 1))
          }
        } catch {
          /* Try the other metadata representations. */
        }
      }
    }
    offset += size + 12
    if (type === 'IEND') break
  }
  let comment: (NaiMetadataParams & { prompt?: string; uc?: string }) | null = null
  let model = text.Source,
    software = text.Software
  try {
    comment = text.Comment ? JSON.parse(text.Comment) : null
  } catch {
    /* Fall back to alpha metadata. */
  }
  if (!comment && stealth) {
    try {
      const compressed = await stealth()
      if (compressed) {
        const data = JSON.parse(await decompress(compressed, 'gzip'))
        comment =
          typeof data.Comment === 'string' ? JSON.parse(data.Comment) : (data.Comment ?? data)
        model = data.Source ?? model
        software = data.Software ?? software
      }
    } catch {
      /* No readable stealth metadata. */
    }
  }
  if (!comment || typeof comment !== 'object' || Array.isArray(comment)) return null
  let local: LocalMetadataParams | undefined
  for (const key of ['nais3-params', 'nais2-params']) {
    if (!text[key]) continue
    try {
      local = JSON.parse(utf8.decode(Uint8Array.from(atob(text[key]), (c) => c.charCodeAt(0))))
      break
    } catch {
      try {
        local = JSON.parse(text[key])
        break
      } catch {
        /* Continue. */
      }
    }
  }
  return normalizeImageMetadata(comment, {
    prompt: comment.prompt ?? text.Description ?? '',
    uc: comment.uc ?? '',
    model,
    software,
    local
  })
}

export function alphaMetadata(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Uint8Array | null {
  const magic = 'stealth_pngcomp'
  const available = width * height
  if (available < (magic.length + 4) * 8) return null
  const readByte = (index: number): number => {
    let value = 0
    for (let bit = 0; bit < 8; bit++) {
      const position = index * 8 + bit,
        x = Math.floor(position / height),
        y = position % height
      value = (value << 1) | (rgba[(y * width + x) * 4 + 3] & 1)
    }
    return value
  }
  for (let i = 0; i < magic.length; i++) if (readByte(i) !== magic.charCodeAt(i)) return null
  let bits = 0
  for (let i = 0; i < 4; i++) bits = bits * 256 + readByte(magic.length + i)
  const count = Math.ceil(bits / 8),
    start = magic.length + 4
  if (count > 4 * 1024 * 1024 || (start + count) * 8 > available) return null
  return Uint8Array.from({ length: count }, (_, i) => readByte(start + i))
}

export async function readMobileImage(filePath: string): Promise<Uint8Array> {
  const url = new URL(filePath, location.origin)
  if (url.origin !== location.origin || !/^\/_capacitor_(?:file|content)_\//.test(url.pathname))
    throw new Error('Image is outside the mobile workspace')
  const response = await fetch(url.href)
  if (!response.ok) throw new Error(`Cannot read image: HTTP ${response.status}`)
  const data = new Uint8Array(await response.arrayBuffer())
  if (data.length > 128 * 1024 * 1024) throw new Error('Image exceeds supported size')
  return data
}

export async function readMobileMetadata(filePath: string): Promise<ImageMetadata | null> {
  const bytes = await readMobileImage(filePath)
  return mobilePngMetadata(bytes, async () => {
    const bitmap = await createImageBitmap(
      new Blob([new Uint8Array(bytes).buffer], { type: 'image/png' })
    )
    try {
      if (bitmap.width * bitmap.height > 32 * 1024 * 1024) return null
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
      const context = canvas.getContext('2d', { willReadFrequently: true })
      if (!context) return null
      context.drawImage(bitmap, 0, 0)
      return alphaMetadata(
        context.getImageData(0, 0, bitmap.width, bitmap.height).data,
        bitmap.width,
        bitmap.height
      )
    } finally {
      bitmap.close()
    }
  })
}
