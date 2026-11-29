import { expect, it } from 'vitest'
import { deflateSync, gzipSync } from 'node:zlib'
import { alphaMetadata, mobilePngMetadata } from '../src/renderer/src/mobile/png-metadata'
function png(type: string, data: Uint8Array): Uint8Array {
  const header = Buffer.alloc(8)
  header.writeUInt32BE(data.length)
  header.write(type, 4)
  return new Uint8Array(
    Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), header, data, Buffer.alloc(4)])
  )
}
it('reads external PNG comments including seed zero without any database record', async () => {
  const meta = await mobilePngMetadata(
    png(
      'tEXt',
      Buffer.from(
        'Comment\0' + JSON.stringify({ prompt: 'tag', uc: 'negative', seed: 0, steps: 28 })
      )
    )
  )
  expect(meta).toMatchObject({ prompt: 'tag', negativePrompt: 'negative', seed: 0, steps: 28 })
})
it('reads compressed text and international UTF-8 comments', async () => {
  const json = JSON.stringify({ prompt: '한글 프롬프트', seed: 42 })
  const itxt = Buffer.concat([Buffer.from('Comment\0\x01\0\0\0'), deflateSync(Buffer.from(json))])
  expect(await mobilePngMetadata(png('iTXt', itxt))).toMatchObject({
    prompt: '한글 프롬프트',
    seed: 42
  })
  expect(
    await mobilePngMetadata(
      png(
        'zTXt',
        Buffer.concat([Buffer.from('Comment\0\0'), deflateSync(Buffer.from('{"seed":123}'))])
      )
    )
  ).toMatchObject({ seed: 123 })
})
it('reads column-major alpha metadata and rejects out-of-bounds lengths', async () => {
  const compressed = gzipSync(
    JSON.stringify({ Comment: JSON.stringify({ prompt: 'stealth', seed: 9 }) })
  )
  const length = Buffer.alloc(4)
  length.writeUInt32BE(compressed.length * 8)
  const packed = Buffer.concat([Buffer.from('stealth_pngcomp'), length, compressed])
  const width = 64,
    height = 64,
    pixels = new Uint8ClampedArray(width * height * 4).fill(254)
  for (let bit = 0; bit < packed.length * 8; bit++) {
    const x = Math.floor(bit / height),
      y = bit % height
    pixels[(y * width + x) * 4 + 3] |= (packed[bit >> 3] >> (7 - (bit & 7))) & 1
  }
  const extracted = alphaMetadata(pixels, width, height)!
  expect(extracted).toEqual(new Uint8Array(compressed))
  expect(
    await mobilePngMetadata(png('IEND', new Uint8Array()), async () => extracted)
  ).toMatchObject({ prompt: 'stealth', seed: 9 })
  expect(alphaMetadata(pixels.subarray(0, 16), 2, 2)).toBeNull()
})
it('returns no metadata for plain images or malformed chunks', async () => {
  expect(await mobilePngMetadata(new Uint8Array([1, 2, 3]))).toBeNull()
  expect(await mobilePngMetadata(png('tEXt', Buffer.from('Comment\0{broken')))).toBeNull()
})
