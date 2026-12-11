import { hiddenWindow, loadSettled, withPageFile } from './raster'

/** The widest list of computed styles a snapshot may ask for. */
const MAX_STYLES = 200
const STYLE_NAME = /^-?[a-z][a-z-]*$/

/** A page already written to disk, whose boxes are read once the browser laid it out. */
export interface PageSnapshotRequest {
  file: string
  width: number
  height: number
  /** The computed styles to read of each box, by CSS property name. */
  styles: string[]
}

/** The app's display lists: a standalone page as one HTML string. */
export type HTMLSnapshotRequest = Omit<PageSnapshotRequest, 'file'> & { html: string }

/**
 * What the browser laid out for a page: every box with its bounds, the computed styles asked
 * for, its place in paint order and its lines of text, as the DevTools protocol's
 * `DOMSnapshot.captureSnapshot` gives them. The page is laid out in a window that is never
 * shown and is not painted. Null when the request is not one this reads.
 */
export async function snapshotPage(request: PageSnapshotRequest): Promise<unknown> {
  const styles = Array.isArray(request.styles) ? request.styles : []
  const named = styles.every((name) => typeof name === 'string' && STYLE_NAME.test(name))
  if (styles.length === 0 || styles.length > MAX_STYLES || !named) return null
  const width = Math.max(1, Math.round(Number(request.width) || 0))
  const height = Math.max(1, Math.round(Number(request.height) || 0))
  const window = hiddenWindow(width, height)
  const protocol = window.webContents.debugger
  try {
    await loadSettled(window, request.file, width, height)
    protocol.attach('1.3')
    return await protocol.sendCommand('DOMSnapshot.captureSnapshot', {
      computedStyles: styles,
      includePaintOrder: true,
      includeDOMRects: false
    })
  } finally {
    if (protocol.isAttached()) protocol.detach()
    window.destroy()
  }
}

/** A snapshot of a page given as one HTML string. */
export function snapshotHTMLPage({ html, ...request }: HTMLSnapshotRequest): Promise<unknown> {
  return withPageFile(html, (file) => snapshotPage({ ...request, file }))
}
