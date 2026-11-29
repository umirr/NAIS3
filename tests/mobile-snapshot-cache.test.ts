import { expect, it, vi } from 'vitest'
import { emptyState } from '../src/renderer/src/browser/browser-db'
import { cachedSnapshotStorage } from '../src/renderer/src/mobile/snapshot-cache'
it('skips unchanged writes and isolates reads from uncommitted edits', async () => {
  const initial = emptyState()
  const disk = { write: vi.fn(async () => undefined) }
  const cache = cachedSnapshotStorage(JSON.stringify(initial), disk)
  const first = (await cache.read())!
  first.settings.draft = 'changed'
  expect((await cache.read())!.settings.draft).toBeUndefined()
  await cache.write(initial)
  expect(disk.write).not.toHaveBeenCalled()
  await cache.write(first)
  expect(disk.write).toHaveBeenCalledTimes(1)
  expect((await cache.read())!.settings.draft).toBe('changed')
  await cache.write(first, { backupBeforeWrite: true })
  expect(disk.write).toHaveBeenCalledTimes(2)
})
it('exposes only durable data while saving and after failed saves', async () => {
  let reject!: (error: Error) => void
  const disk = {
    write: vi.fn(
      () =>
        new Promise<void>((_, no) => {
          reject = no
        })
    )
  }
  const cache = cachedSnapshotStorage(null, disk)
  const saving = cache.write(emptyState())
  expect(await cache.read()).toBeNull()
  reject(new Error('disk full'))
  await expect(saving).rejects.toThrow('disk full')
  expect(await cache.read()).toBeNull()
})
