// @vitest-environment happy-dom
import { beforeEach, expect, it, vi } from 'vitest'
import { useMetadataStore } from '../src/renderer/src/stores/metadata-store'
import { useScenesStore } from '../src/renderer/src/stores/scenes-store'
import { useGenerationStore } from '../src/renderer/src/stores/generation-store'
vi.mock('../src/renderer/src/stores/toast-store', () => ({ toast: vi.fn() }))
function deferred<T>() {
  let resolve!: (value: T) => void, reject!: (error: Error) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}
beforeEach(() => {
  useMetadataStore.getState().close()
  useGenerationStore.getState().cancelInpaint()
  useGenerationStore.setState({ viewingFilePath: null })
  useScenesStore.setState({ selectedId: 1, images: [], imagesTotal: 0, imagesLoading: false })
})
it('ignores old metadata responses, including after the dialog is closed', async () => {
  const first = deferred<unknown>(),
    second = deferred<unknown>()
  const invoke = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
  window.nais = { runtime: 'browser', invoke } as unknown as typeof window.nais
  const a = useMetadataStore.getState().show({ filePath: '/a.png' })
  const b = useMetadataStore.getState().show({ filePath: '/b.png' })
  second.resolve({ meta: { prompt: 'second', negativePrompt: '', seed: 2 } })
  await b
  first.resolve({ meta: { prompt: 'first', negativePrompt: '', seed: 1 } })
  await a
  expect(useMetadataStore.getState().meta?.seed).toBe(2)
  const last = deferred<unknown>()
  invoke.mockReturnValueOnce(last.promise)
  const c = useMetadataStore.getState().show({ filePath: '/c.png' })
  useMetadataStore.getState().close()
  last.resolve({ meta: { prompt: 'late', negativePrompt: '', seed: 3 } })
  await c
  expect(useMetadataStore.getState()).toMatchObject({ open: false, loading: false, meta: null })
})
it('does not reopen a cancelled inpaint editor when its image arrives late', async () => {
  const image = deferred<unknown>()
  window.nais = { invoke: vi.fn(() => image.promise) } as unknown as typeof window.nais
  const pending = useGenerationStore.getState().startInpaintFromPath('/image.png')
  useGenerationStore.getState().cancelInpaint()
  image.resolve({ base64: 'image', width: 64, height: 64 })
  await pending
  expect(useGenerationStore.getState().inpaintTarget).toBeNull()
})
it('releases failed image loading and avoids clearing an already selected scene', async () => {
  const invoke = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue({ items: [], total: 0 })
  window.nais = { invoke } as unknown as typeof window.nais
  await useScenesStore.getState().loadImages(1, true)
  expect(useScenesStore.getState().imagesLoading).toBe(false)
  await useScenesStore.getState().loadImages(1, false)
  expect(invoke).toHaveBeenCalledTimes(2)
  useScenesStore.setState({
    images: [{ id: 1, filePath: '/one', seed: 0, favorite: false }],
    imagesTotal: 3
  })
  useScenesStore.getState().select(1)
  expect(useScenesStore.getState().images).toHaveLength(1)
  const deletion = deferred<unknown>()
  invoke.mockImplementation((channel: string) =>
    channel === 'images:delete' ? deletion.promise : Promise.resolve({ items: [], total: 0 })
  )
  const first = useScenesStore.getState().deleteImage(1)
  await useScenesStore.getState().deleteImage(1)
  expect(useScenesStore.getState().imagesTotal).toBe(2)
  expect(invoke.mock.calls.filter((call) => call[0] === 'images:delete')).toHaveLength(1)
  deletion.resolve(undefined)
  await first
})

it('reloads the current scene after deletion fails instead of leaving a missing entry', async () => {
  const original = { id: 9, filePath: '/nine', seed: 0, favorite: false }
  useScenesStore.setState({ images: [original], imagesTotal: 1 })
  const invoke = vi.fn((channel: string) =>
    channel === 'images:delete'
      ? Promise.reject(new Error('storage denied'))
      : Promise.resolve({ items: [original], total: 1 })
  )
  window.nais = { invoke } as unknown as typeof window.nais
  await useScenesStore.getState().deleteImage(9)
  expect(useScenesStore.getState().images).toEqual([original])
  expect(useScenesStore.getState().imagesTotal).toBe(1)
})
