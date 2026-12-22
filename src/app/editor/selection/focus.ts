import type { SceneGraph } from '@kalka/scene-graph'

type LayerTree = Pick<SceneGraph, 'getChildren' | 'getNode' | 'getPages'>

/** What focusing needs from the editor, so a caller can drive it without a whole store. */
export interface FocusStore {
  graph: LayerTree
  state: { currentPageId: string }
  select: (ids: string[]) => void
  zoomToSelection: () => void
  /** Loads a page's layers without showing it; imported pages load them on first visit. */
  loadPageNodes: (pageId: string) => Promise<void>
  switchPage: (pageId: string) => Promise<void>
  /** How many page switches have started, which tells when someone else's came in between. */
  pageSwitchCount: () => number
}

/** `superseded` when the user switched pages while other pages were being searched. */
export type FocusByNameResult = 'found' | 'missing' | 'superseded'

/**
 * The layers under `rootId` with this exact name, in document order. A link names one layer, so
 * case counts; `find_nodes` is the forgiving search.
 */
export function findNodesByName(
  graph: LayerTree,
  rootId: string,
  name: string,
  matches: string[] = []
): string[] {
  for (const layer of graph.getChildren(rootId)) {
    if (layer.name === name) matches.push(layer.id)
    findNodesByName(graph, layer.id, name, matches)
  }
  return matches
}

/** Selects the layers that still exist and zooms to them; false when none does. */
export function focusNodes(store: FocusStore, ids: readonly string[]): boolean {
  const live = ids.filter((id) => store.graph.getNode(id))
  if (live.length === 0) return false
  store.select(live)
  store.zoomToSelection()
  return true
}

function pageOf(graph: LayerTree, id: string | null): string | null {
  const node = id === null ? undefined : graph.getNode(id)
  if (!node) return null
  return node.type === 'CANVAS' ? node.id : pageOf(graph, node.parentId)
}

/** Shows a page; false when another switch came in while it loaded, which wins. */
async function showPage(store: FocusStore, pageId: string): Promise<boolean> {
  const expected = store.pageSwitchCount() + 1
  await store.switchPage(pageId)
  return store.pageSwitchCount() === expected && store.state.currentPageId === pageId
}

/**
 * Focuses the layers that share the first live one's page, showing that page first: an agent
 * can work on another page than the one on screen.
 */
export async function focusNodesOnTheirPage(
  store: FocusStore,
  ids: readonly string[]
): Promise<boolean> {
  const placed = ids.map((id) => ({ id, pageId: pageOf(store.graph, id) }))
  const pageId = placed.find((layer) => layer.pageId)?.pageId
  if (!pageId) return false
  if (pageId !== store.state.currentPageId && !(await showPage(store, pageId))) return false
  const together = placed.filter((layer) => layer.pageId === pageId)
  return focusNodes(
    store,
    together.map(({ id }) => id)
  )
}

/**
 * Focuses every layer with this exact name on the current page, or else on the first other page
 * that has one. Other pages load without being shown, so a miss leaves the view where it was,
 * and a page the user goes to meanwhile wins over the search.
 */
export async function focusNodesByName(
  store: FocusStore,
  name: string
): Promise<FocusByNameResult> {
  const { currentPageId } = store.state
  if (focusNodes(store, findNodesByName(store.graph, currentPageId, name))) return 'found'
  const switches = store.pageSwitchCount()
  for (const { id } of store.graph.getPages()) {
    if (id === currentPageId) continue
    await store.loadPageNodes(id)
    if (store.pageSwitchCount() !== switches) return 'superseded'
    const matches = findNodesByName(store.graph, id, name)
    if (matches.length === 0) continue
    if (!(await showPage(store, id))) return 'superseded'
    return focusNodes(store, matches) ? 'found' : 'missing'
  }
  return 'missing'
}
