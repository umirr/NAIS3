/** Size a textarea and, optionally, its presentation-layer host without an inner scrollbar. */
export function autoGrowTextarea(
  textarea: HTMLTextAreaElement,
  host: HTMLElement = textarea
): (() => void) & { resize: () => void } {
  const previousHeight = host.style.height
  const previousOverflow = textarea.style.overflowY
  let width = -1
  const resize = (): void => {
    if (textarea.clientWidth === 0) return
    const page = textarea.closest('.mobile-page')
    const scroll = page?.scrollTop
    textarea.style.height = '0px'
    const height = Math.max(96, textarea.scrollHeight + 2)
    if (host !== textarea) textarea.style.height = ''
    host.style.height = `${height}px`
    textarea.style.overflowY = 'hidden'
    if (page && scroll !== undefined) page.scrollTop = scroll
  }
  resize()
  const observer = new ResizeObserver(() => {
    if (textarea.clientWidth === width) return
    width = textarea.clientWidth
    resize()
  })
  observer.observe(textarea)
  let disposed = false
  void document.fonts?.ready.then(() => {
    if (!disposed) resize()
  })
  const cleanup = (): void => {
    disposed = true
    observer.disconnect()
    host.style.height = previousHeight
    textarea.style.overflowY = previousOverflow
  }
  return Object.assign(cleanup, { resize })
}
