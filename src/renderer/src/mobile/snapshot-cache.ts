import type { BrowserState } from '../browser/browser-db'

/** Cache only committed data; each reader receives its own mutable snapshot. */
export function cachedSnapshotStorage(
  initial: string | null,
  disk: { write(value: string, options?: { backupBeforeWrite?: boolean }): Promise<void> }
): {
  read(): Promise<BrowserState | null>
  write(state: BrowserState, options?: { backupBeforeWrite?: boolean }): Promise<void>
} {
  let committed = initial
  return {
    async read() {
      return committed === null ? null : (JSON.parse(committed) as BrowserState)
    },
    async write(state, options) {
      const value = JSON.stringify(state)
      if (value === committed && !options?.backupBeforeWrite) return
      await disk.write(value, options)
      committed = value
    }
  }
}
