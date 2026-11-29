import type { GenerationRequest } from '@shared/types'
import { inpaintingModelFor } from '@shared/nai-models'
import { snapNaiResolution } from '@shared/nai-resolution'

export async function prepareMobileInpaint(
  request: GenerationRequest,
  prepare: (input: {
    imageBase64: string
    maskBase64: string
    width: number
    height: number
  }) => Promise<{ imageBase64: string; maskBase64: string }>
): Promise<GenerationRequest> {
  const source = request.source
  if (!source?.maskBase64) throw new Error('A painted inpaint mask is required')
  if (![request.width, request.height].every((value) => Number.isFinite(value) && value > 0))
    throw new Error('Invalid inpaint dimensions')
  if (
    ![source.strength, source.noise].every(
      (value) => Number.isFinite(value) && value >= 0 && value <= 1
    )
  )
    throw new Error('Invalid inpaint strength or noise')
  const size = snapNaiResolution(request.width, request.height)
  const images = await prepare({
    imageBase64: source.imageBase64,
    maskBase64: source.maskBase64,
    ...size
  })
  if (!images.imageBase64 || !images.maskBase64)
    throw new Error('Inpaint images could not be prepared')
  return {
    ...request,
    ...size,
    model: inpaintingModelFor(request.model),
    source: { ...source, ...images }
  }
}
