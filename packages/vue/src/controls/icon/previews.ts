import { shallowRef } from 'vue'

import { useEditor } from '#vue/editor/context'

/**
 * The drawings of icons, asked for as their names come up. What is asked for in one tick is one
 * request, so a page of a grid is not a request for each icon.
 */
export function useIconPreviews() {
  const editor = useEditor()
  /** The SVG markup of each icon drawn so far, by name. */
  const previews = shallowRef<ReadonlyMap<string, string>>(new Map())
  const asked = new Set<string>()
  let queue: string[] = []

  async function drawQueue(): Promise<void> {
    const names = queue
    queue = []
    try {
      const drawn = await editor.iconProvider.previews(names)
      previews.value = new Map([...previews.value, ...drawn])
    } catch (error) {
      // Forgotten, so the next page or search that has them asks again.
      for (const name of names) asked.delete(name)
      console.warn('Icon previews could not be loaded', error)
    }
  }

  function want(names: readonly string[]): void {
    const isFirst = queue.length === 0
    for (const name of names) {
      if (asked.has(name)) continue
      asked.add(name)
      queue.push(name)
    }
    if (isFirst && queue.length > 0) queueMicrotask(() => void drawQueue())
  }

  return { previews, want }
}
