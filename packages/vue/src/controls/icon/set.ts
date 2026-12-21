import { countBy } from 'es-toolkit'
import { ref, shallowRef } from 'vue'

import type { IconCollection } from '@kalka/core/icons'
import { readIcon, type SceneNode } from '@kalka/scene-graph'

import { useEditor } from '#vue/editor/context'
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
  const scopeIds = useSceneComputed(() => {
    const selected = [...editor.state.selectedIds]
    return selected.length > 0 ? selected : [editor.state.currentPageId]
  })
  /** Whether the scope is the whole page, for saying what a swap will change. */
  const wholePage = useSceneComputed(() => editor.state.selectedIds.size === 0)

  const icons = useSceneComputed(() => {
    const found: SceneNode[] = []
    const seen = new Set<string>()
    const visit = (id: string) => {
      const node = editor.graph.getNode(id)
      if (!node || seen.has(id)) return
      seen.add(id)
      if (readIcon(node)) found.push(node)
      else for (const childId of node.childIds) visit(childId)
    }
    for (const id of scopeIds.value) visit(id)
    return found
  })

  /** The sets the icons come from, by prefix, with how many icons each. */
  const prefixes = useSceneComputed(() =>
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
