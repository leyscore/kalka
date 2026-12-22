import { useLocalStorage } from '@vueuse/core'

import type { LibraryCatalogSource } from './catalog/routed'

/** What a person chose about libraries, kept on this device. */
const stored = useLocalStorage<{
  catalogSource: LibraryCatalogSource
  /** By library id; the assets of higher ones are offered first. */
  priorities: Record<string, number>
}>('kalka:library-preferences', { catalogSource: 'local', priorities: {} })

export const readLibraryCatalogSource = (): LibraryCatalogSource => stored.value.catalogSource

export function writeLibraryCatalogSource(catalogSource: LibraryCatalogSource): void {
  stored.value = { ...stored.value, catalogSource }
}

export function readLibraryPriority(libraryId: string): number {
  const priority: unknown = stored.value.priorities[libraryId]
  return Number.isFinite(priority) ? Number(priority) : 0
}

export function writeLibraryPriority(libraryId: string, priority: number): void {
  if (!Number.isFinite(priority)) throw new TypeError('Library priority must be finite')
  const priorities = { ...stored.value.priorities, [libraryId]: priority }
  stored.value = { ...stored.value, priorities }
}
