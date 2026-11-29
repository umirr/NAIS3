import { expect, it, vi } from 'vitest'
import { SingleFlight } from '../src/renderer/src/lib/single-flight'
it('shares overlapping actions, keeps other actions independent, and allows a retry', async () => {
  const gate = new SingleFlight()
  let resolve!: (value: number) => void
  const work = vi.fn(
    () =>
      new Promise<number>((done) => {
        resolve = done
      })
  )
  const calls = Array.from({ length: 40 }, () => gate.run('submit', work))
  expect(gate.has('submit')).toBe(true)
  await Promise.resolve()
  expect(work).toHaveBeenCalledOnce()
  expect(await gate.run('other', async () => 2)).toBe(2)
  resolve(1)
  expect(await Promise.all(calls)).toEqual(Array(40).fill(1))
  expect(gate.has('submit')).toBe(false)
  await expect(
    gate.run('submit', async () => {
      throw new Error('failure')
    })
  ).rejects.toThrow('failure')
  expect(await gate.run('submit', async () => 3)).toBe(3)
})
