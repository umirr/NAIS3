/** Share only overlapping copies of the same action; failure never poisons the next attempt. */
export class SingleFlight {
  private readonly pending = new Map<string, Promise<unknown>>()
  has(key: string): boolean {
    return this.pending.has(key)
  }
  run<T>(key: string, action: () => Promise<T>): Promise<T> {
    const existing = this.pending.get(key)
    if (existing) return existing as Promise<T>
    const task = Promise.resolve()
      .then(action)
      .finally(() => {
        if (this.pending.get(key) === task) this.pending.delete(key)
      })
    this.pending.set(key, task)
    return task
  }
}
