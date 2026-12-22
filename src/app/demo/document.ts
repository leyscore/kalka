import type { EditorStore } from '@/app/editor/session'

import { fitDemoFirstScreen, fitDemoPagesOnFirstVisit } from './viewport'

/**
 * Learn the basics, a page of lessons drawn on real layers, zipped from `assets/demo` by
 * `tools/generate/demo` before the app is served or bundled.
 */
const DEMO = { url: '/demo.kalka', name: 'Demo.kalka' }
/**
 * The engine showcase the browser tests drive, built from `tools/generate/demo`. The dev server
 * serves it; it is never bundled.
 */
const FIXTURE = { url: '/demo-fixture.fig', name: 'Demo.fig' }

async function fetchDemo({ url, name }: typeof DEMO): Promise<File> {
  const response = await fetch(url)
  if (response.ok) return new File([await response.arrayBuffer()], name)
  throw new Error(`The demo document is unavailable (${response.status})`)
}

/** Tells later whether the tab holds nothing but the document it has now, which must be empty. */
function watchBlankDocument(store: EditorStore): () => boolean {
  const { graph } = store
  return () => {
    const { preparation, currentPageId } = store.state
    if (store.graph !== graph || preparation) return false
    return graph.getChildren(currentPageId).length === 0
  }
}

/**
 * Opens the bundled demo document like any file: behind the canvas loader, with pages
 * materialized as they are visited. Each page opens on its first screen on its first visit, and
 * design-check markers stay off the canvas until another document opens, so visitors see the
 * design rather than the lint of a page that ships as it is.
 * A file opened, or a layer drawn, while the demo loads keeps the tab.
 * `fixture` opens the engine showcase instead, on the dev server only, with each page fitted
 * whole: its pages are short boards the browser tests capture in full.
 */
export async function openDemoDocument(
  store: EditorStore,
  options: { fixture?: boolean } = {}
): Promise<void> {
  const fixture = options.fixture === true && import.meta.env.DEV
  const source = fixture ? FIXTURE : DEMO
  const isStillBlank = watchBlankDocument(store)
  const file = await fetchDemo(source)
  if (!isStillBlank()) return
  await (fixture ? store.openFigFile(file) : store.openKalkaFile(file))
  store.designCheck.muteMarkers()
  const fit = fixture ? () => store.zoomToFit() : () => fitDemoFirstScreen(store)
  fit()
  const [, ...unseen] = store.graph.getPages().map(({ id }) => id)
  fitDemoPagesOnFirstVisit(store, unseen, fit)
}
