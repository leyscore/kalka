import { WRITTEN_ELEMENT_ATTR, writtenMarkup, type WrittenHTML } from '@kalka/scene-graph'

/** A value is read as soon as it is set, not on its way there. */
const AT_ONCE = '<style>*{transition:none!important;animation:none!important}</style>'

/** A component's code laid out by the browser, out of sight, to ask what its styles come to. */
export interface LaidOut {
  page: Document
  element: (id: number) => HTMLElement | null
  styleOf: (element: HTMLElement) => CSSStyleDeclaration
}

/**
 * Lays a component out as it is on the canvas and lets `read` look at it. Nothing in the frame
 * runs: it may not have scripts.
 */
export async function withPage<T>(
  code: WrittenHTML,
  width: number,
  read: (laid: LaidOut) => T
): Promise<T> {
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-same-origin')
  frame.setAttribute('aria-hidden', 'true')
  frame.tabIndex = -1
  Object.assign(frame.style, {
    position: 'fixed',
    left: '-20000px',
    width: `${Math.max(1, Math.round(width))}px`,
    height: '900px',
    visibility: 'hidden'
  })
  frame.srcdoc = `<!doctype html>${AT_ONCE}${writtenMarkup(code, width) ?? code.html}`
  const loaded = new Promise((resolve) => {
    frame.addEventListener('load', resolve, { once: true })
  })
  document.body.append(frame)
  try {
    await loaded
    const { contentDocument: page, contentWindow: view } = frame
    if (!page || !view) throw new Error('The component could not be laid out.')
    return read({
      page,
      styleOf: (element) => view.getComputedStyle(element),
      element: (id) => page.querySelector<HTMLElement>(`[${WRITTEN_ELEMENT_ATTR}="${id}"]`)
    })
  } finally {
    frame.remove()
  }
}
