import { expect, it, vi } from 'vitest'
import type { GenerationRequest } from '../src/shared/types'
import { prepareMobileInpaint } from '../src/renderer/src/mobile/inpaint-request'
import { buildGenerateImagePayload } from '../src/main/nai/payload'
const request: GenerationRequest = {
  prompt: 'tag',
  negativePrompt: '',
  model: 'nai-diffusion-4-5-full',
  width: 835,
  height: 1213,
  steps: 28,
  cfgScale: 5,
  cfgRescale: 0,
  sampler: 'k_euler_ancestral',
  noiseSchedule: 'karras',
  seed: 42,
  variety: false,
  qualityToggle: false,
  ucPreset: 4,
  characterPrompts: [],
  useCoords: false,
  source: { imageBase64: 'original', maskBase64: 'painted', strength: 1, noise: 0 }
}
it('normalizes images once, switches the inpaint model and sends infill with the mask', async () => {
  const prepare = vi.fn(async () => ({
    imageBase64: 'prepared-image',
    maskBase64: 'prepared-mask'
  }))
  const next = await prepareMobileInpaint(request, prepare)
  expect(next).toMatchObject({
    width: 832,
    height: 1216,
    model: 'nai-diffusion-4-5-full-inpainting'
  })
  expect(request.source!.imageBase64).toBe('original')
  expect(prepare).toHaveBeenCalledOnce()
  const payload = buildGenerateImagePayload(next, {
    i2i: { ...next.source!, extraNoiseSeed: 41, colorCorrect: false }
  })
  expect(payload.action).toBe('infill')
  expect(payload.parameters).toMatchObject({
    image: 'prepared-image',
    mask: 'prepared-mask',
    request_type: 'NativeInfillingRequest',
    noise: 0
  })
})
it('rejects missing masks and invalid parameters before native image preparation', async () => {
  const prepare = vi.fn()
  await expect(
    prepareMobileInpaint(
      { ...request, source: { ...request.source!, maskBase64: undefined } },
      prepare
    )
  ).rejects.toThrow('mask')
  await expect(
    prepareMobileInpaint({ ...request, source: { ...request.source!, noise: NaN } }, prepare)
  ).rejects.toThrow('strength or noise')
  expect(prepare).not.toHaveBeenCalled()
})
