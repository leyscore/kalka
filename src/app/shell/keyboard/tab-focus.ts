/**
 * Tells the styles whether focus last moved with the Tab key, as `data-tab-focus` on the page:
 * a field shows its border then, and stays quiet when it is clicked. `:focus-visible` cannot
 * tell the two apart, since it always matches a field that takes text.
 */
export function followTabFocus(root: HTMLElement = document.documentElement): () => void {
  const stop = new AbortController()
  const options = { capture: true, signal: stop.signal }
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab') root.dataset.tabFocus = ''
    },
    options
  )
  window.addEventListener('pointerdown', () => delete root.dataset.tabFocus, options)
  return () => stop.abort()
}
