// @vitest-environment happy-dom
import { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { PromptPanel } from '../src/renderer/src/components/prompt-panel'
import { useGenerationStore } from '../src/renderer/src/stores/generation-store'
vi.mock('../src/renderer/src/lib/i18n', () => ({ useT: () => (key: string) => key }))

it('keeps prompt editors in the prompt page and generation actions in the generation page', async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  window.nais = {
    runtime: 'browser',
    invoke: vi.fn(async () => ({ items: [], counts: [0], value: null })),
    on: () => () => undefined
  } as unknown as typeof window.nais
  localStorage.clear()
  useGenerationStore.setState({ promptSplitEnabled: false, source: null })
  const element = document.createElement('div')
  document.body.append(element)
  const root = createRoot(element)
  try {
    await act(async () => root.render(h(PromptPanel, { mobileSection: 'generation' })))
    expect(element.querySelectorAll('[data-prompt-input]')).toHaveLength(0)
    expect(
      [...element.querySelectorAll('button')].some((button) => button.textContent === 'ui.generate')
    ).toBe(true)
    await act(async () => root.render(h(PromptPanel, { mobileSection: 'prompt' })))
    expect(element.querySelectorAll('[data-prompt-input]')).toHaveLength(2)
    expect(
      [...element.querySelectorAll('button')].some((button) => button.textContent === 'ui.generate')
    ).toBe(false)
    expect(element.querySelector('.cursor-row-resize')).toBeNull()
  } finally {
    await act(async () => root.unmount())
    element.remove()
  }
})
