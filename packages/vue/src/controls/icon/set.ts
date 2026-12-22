import { countBy } from 'es-toolkit'
import { computed, ref, shallowRef } from 'vue'

import type { IconCollection } from '@kalka/core/icons'
import {
  hasPluginData,
  KALKA_PLUGIN_DATA,
  readIcon,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { useEditor } from '#vue/editor/context'
import { useEditorEvent } from '#vue/editor/events/use'
import { useSceneComputed } from '#vue/internal/scene-computed/use'

/** What a set swap did: how many icons it redrew and which it found no counterpart for. */
export interface IconSetSwapResult {
  swapped: number
  missing: string[]
}

/**
 * Headless state for swapping the icon set of everything in view at once: the icons inside the
 * selected layers, or on the page when nothing is selected, the sets they come from, and the
 * swap itself. A single selected icon is left to the icon's own section.
 */
export function useIconSet() {
  const editor = useEditor()

  /** The layers the swap reaches: the selection, else the page. */
  const scopeIds = computed(() => {
    const selected = [...editor.state.selectedIds]
    return selected.length > 0 ? selected : [editor.state.currentPageId]
  })
  /** Whether the scope is the whole page, for saying what a swap will change. */
  const wholePage = useSceneComputed(() => editor.state.selectedIds.size === 0)

  // Finding the icons walks every layer in scope, the whole page when nothing is selected. It
  // runs again only after an edit that can add, remove or move an icon, not after every edit,
  // such as each keystroke in a text or each step of a drag. The page's icons are kept until
  // such an edit, so clearing the selection does not walk the whole page again.
  const iconsRevision = shallowRef(0)
  let found = new Set<string>()
  let page: FoundIcons | null = null
  const icons = computed(() => {
    const revision = iconsRevision.value
    const ids = scopeIds.value
    const { graph } = editor
    const onPage = editor.state.selectedIds.size === 0
    if (onPage && page?.graph === graph && page.scopeId === ids[0] && page.revision === revision) {
      found = page.ids
      return page.nodes
    }
    const nodes = findIcons(graph, ids)
    found = new Set(nodes.map((node) => node.id))
    if (onPage) page = { graph, scopeId: ids[0], revision, nodes, ids: found }
    return nodes
  })
  const refresh = () => iconsRevision.value++
  const refreshIf = (changed: boolean) => {
    if (changed) refresh()
  }
  useEditorEvent('graph:replaced', refresh)
  useEditorEvent('node:created', (node) => refreshIf(isIcon(node)))
  useEditorEvent('nodes:loaded', (ids) => {
    const loaded = new Set(ids)
    refreshIf(idsWithIconData(editor.graph).some((id) => loaded.has(id)))
  })
  useEditorEvent('node:deleted', (id) => refreshIf(found.has(id) || !!page?.ids.has(id)))
  useEditorEvent('node:updated', (_id, changes, previous) =>
    refreshIf(
      'pluginData' in changes && (isIconData(changes.pluginData) || isIconData(previous.pluginData))
    )
  )
  // A layer moved in or out of the scope brings the icons inside it along.
  useEditorEvent('node:reparented', (id) => refreshIf(holdsIcon(editor.graph, id)))
  useEditorEvent('node:reordered', (id) => refreshIf(holdsIcon(editor.graph, id)))

  /** The sets the icons come from, by prefix, with how many icons each. */
  const prefixes = computed(() =>
    countBy(icons.value, (node) => readIcon(node)?.name.split(':')[0] ?? '')
  )

  /** A lone selected icon has its own section to swap it. */
  const loneIcon = useSceneComputed(() => {
    const [only] = [...editor.state.selectedIds]
    const node = editor.state.selectedIds.size === 1 ? editor.graph.getNode(only) : undefined
    return !!node && !!readIcon(node)
  })

  const sets = shallowRef<IconCollection[]>([])
  const setsLoading = ref(false)
  async function loadSets() {
    if (sets.value.length > 0 || setsLoading.value) return
    setsLoading.value = true
    try {
      // Sets drawn in their own colors cannot take an icon's color, so they make no swap.
      sets.value = (await editor.iconProvider.collections()).filter((info) => !info.multicolor)
    } catch (error) {
      console.warn('Icon sets could not be loaded', error)
    } finally {
      setsLoading.value = false
    }
  }

  const swapping = ref(false)
  async function swap(prefix: string): Promise<IconSetSwapResult | null> {
    if (swapping.value || icons.value.length === 0) return null
    swapping.value = true
    try {
      return await editor.swapIconSet(scopeIds.value, prefix)
    } finally {
      swapping.value = false
    }
  }

  return { icons, prefixes, wholePage, loneIcon, sets, setsLoading, loadSets, swapping, swap }
}

/** The icons found on a page, kept while nothing that moves an icon happens. */
interface FoundIcons {
  graph: SceneGraph
  scopeId: string
  revision: number
  nodes: SceneNode[]
  ids: Set<string>
}

function isIconData(entries: SceneNode['pluginData'] | undefined): boolean {
  return hasPluginData(entries, KALKA_PLUGIN_DATA.icon)
}

/** Whether the node is an icon, checking for its entry before reading it, which is far cheaper. */
function isIcon(node: Pick<SceneNode, 'pluginData'>): boolean {
  return isIconData(node.pluginData) && !!readIcon(node)
}

/** The layers with an icon's entry in their plugin data, and maybe a few without. */
function idsWithIconData(graph: SceneGraph): string[] {
  return graph.nodeIdsHolding('pluginData', KALKA_PLUGIN_DATA.icon.key)
}

/** The icons under the scope's layers, in document order, without the inside of an icon. */
function findIcons(graph: SceneGraph, scopeIds: readonly string[]): SceneNode[] {
  // Only the layers above an icon are walked: a page may hold a hundred thousand others.
  const candidates = new Set(idsWithIconData(graph))
  const above = new Map<string, readonly string[]>()
  for (let level = [...candidates]; level.length > 0;) {
    const layers = graph.readNodeFields(level, ['parentId', 'childIds'])
    for (const { id, childIds } of layers) above.set(id, childIds)
    const parents = new Set(layers.map(({ parentId }) => parentId))
    level = [...parents].filter((id): id is string => id !== null && !above.has(id))
  }
  // A layer selected with its parent is walked twice; its icons are kept once, where first met.
  const found = new Set<SceneNode>()
  const visit = (id: string) => {
    const node = candidates.has(id) ? graph.getNode(id) : undefined
    if (node && isIcon(node)) found.add(node)
    else above.get(id)?.forEach(visit)
  }
  scopeIds.forEach(visit)
  return [...found]
}

/** Whether the layer is an icon or has one inside it. */
function holdsIcon(graph: SceneGraph, id: string): boolean {
  const node = graph.getNode(id)
  if (!node) return false
  return isIconData(node.pluginData) || node.childIds.some((childId) => holdsIcon(graph, childId))
}
