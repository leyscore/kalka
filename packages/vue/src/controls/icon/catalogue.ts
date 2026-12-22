import { ref, shallowRef } from 'vue'

import type { IconCollection } from '@kalka/core/icons'

import { useEditor } from '#vue/editor/context'

/** The set an icon is from: `lucide` for `lucide:house`. */
export function iconPrefix(name: string): string {
  return name.slice(0, name.indexOf(':'))
}

/** The icon sets there are, loaded the first time they are needed, and their names. */
export function useIconCatalogue() {
  const editor = useEditor()
  const sets = shallowRef<IconCollection[]>([])
  const setsLoading = ref(false)
  const names = shallowRef<ReadonlyMap<string, string>>(new Map())

  /** Learns the names of sets, by prefix. */
  function learn(found: Iterable<readonly [string, { name: string }]>): void {
    const next = new Map(names.value)
    for (const [prefix, { name }] of found) next.set(prefix, name)
    names.value = next
  }

  async function loadSets(): Promise<void> {
    if (setsLoading.value || sets.value.length > 0) return
    setsLoading.value = true
    try {
      sets.value = await editor.iconProvider.collections()
      learn(sets.value.map((set) => [set.prefix, set]))
    } catch (error) {
      // Only choosing a set needs the catalogue; a search works without it.
      console.warn('Icon sets could not be loaded', error)
    } finally {
      setsLoading.value = false
    }
  }

  /** The name of an icon's set, such as Lucide, or its prefix until that is known. */
  function setName(icon: string): string {
    const prefix = iconPrefix(icon)
    return names.value.get(prefix) ?? prefix
  }

  return { sets, setsLoading, loadSets, learn, setName }
}
