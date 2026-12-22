/** How long measuring waits for the page's web fonts before it goes ahead without them. */
const FONT_WAIT_MS = 4000

/** Resolves once the page's fonts have loaded, or have had their time to. */
export function fontsLoaded(browserDocument: Document): Promise<void> {
  const view = browserDocument.defaultView
  if (!view || !('fonts' in browserDocument)) return Promise.resolve()
  return new Promise((resolve) => {
    const timer = view.setTimeout(resolve, FONT_WAIT_MS)
    void browserDocument.fonts.ready.then(() => {
      view.clearTimeout(timer)
      resolve()
      return undefined
    })
  })
}

/**
 * Gives a measuring page the faces the editor loaded, which text in them is measured with.
 */
export function shareFonts(from: Document, to: Document): void {
  if (!('fonts' in from) || !('fonts' in to)) return
  for (const face of from.fonts) {
    if (face.status !== 'loaded') continue
    try {
      to.fonts.add(face)
      // oxlint-disable-next-line kalka/no-silent-catch -- A face a stylesheet declares belongs to its own document.
    } catch {}
  }
}
