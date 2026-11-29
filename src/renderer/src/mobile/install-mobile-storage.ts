import { configureWorkspaceStorage, type BrowserState } from '../browser/browser-db'
import { cachedSnapshotStorage } from './snapshot-cache'
import { isAndroid, nativeStorage } from './native-storage'

export async function installMobileStorage(): Promise<void> {
  if (!isAndroid()) return
  // Fail before mounting editors if the encrypted workspace is unreadable.
  const initial = await nativeStorage.readSnapshot()
  if (initial.value !== null) {
    const parsed = JSON.parse(initial.value) as BrowserState
    if (!Number.isSafeInteger(parsed.nextId) || !parsed.settings || !Array.isArray(parsed.images)) {
      throw new Error('Invalid saved mobile workspace')
    }
  }
  configureWorkspaceStorage(
    cachedSnapshotStorage(initial.value, {
      async write(value, options) {
        await nativeStorage.writeSnapshot({ value, ...options })
      }
    })
  )
}
