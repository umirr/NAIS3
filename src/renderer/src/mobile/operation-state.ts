import { SingleFlight } from '../lib/single-flight'
export const mobileActions = new SingleFlight()
let restoring = false
const listeners = new Set<() => void>()
export const restoreInProgress = (): boolean => restoring
export function setRestoreInProgress(value: boolean): void {
  restoring = value
  for (const listener of listeners) listener()
}
export function subscribeRestore(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
