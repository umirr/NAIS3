// @vitest-environment happy-dom
import { expect, it, vi } from 'vitest'
import { autoGrowTextarea } from '../src/renderer/src/lib/auto-grow-textarea'
it('grows and shrinks with content, preserves page scrolling, and responds when a hidden page opens', () => {
  let callback: () => void = () => undefined
  const disconnect = vi.fn()
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        callback = cb
      }
      observe() {}
      disconnect = disconnect
    }
  )
  const page = document.createElement('section')
  page.className = 'mobile-page'
  const host = document.createElement('div'),
    textarea = document.createElement('textarea')
  host.append(textarea)
  page.append(host)
  document.body.append(page)
  let width = 0,
    height = 520
  Object.defineProperty(textarea, 'clientWidth', { get: () => width })
  Object.defineProperty(textarea, 'scrollHeight', { get: () => height })
  page.scrollTop = 42
  const cleanup = autoGrowTextarea(textarea, host)
  expect(host.style.height).toBe('')
  width = 320
  callback()
  expect(host.style.height).toBe('522px')
  expect(textarea.style.overflowY).toBe('hidden')
  expect(page.scrollTop).toBe(42)
  height = 120
  width = 280
  callback()
  expect(host.style.height).toBe('122px')
  height = 240
  cleanup.resize()
  expect(host.style.height).toBe('242px')
  expect(disconnect).not.toHaveBeenCalled()
  cleanup()
  expect(disconnect).toHaveBeenCalledOnce()
  expect(host.style.height).toBe('')
  page.remove()
  vi.unstubAllGlobals()
})
