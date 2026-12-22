import { pick } from 'es-toolkit/object'
import * as v from 'valibot'

import type { SceneNode } from '@kalka/scene-graph'

import type { FigmaAPI } from '#core/figma-api'
import { getComponentCatalog } from '#core/tools/component-catalog'
import { number, oneOf, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

export interface DocumentComponentResult {
  id: string
  name: string
  type: string
  page: string
  source: 'document'
}

export interface LibraryComponentResult {
  libraryId: string
  libraryName: string
  revisionId: string
  assetKey: string
  name: string
  type: string
  description: string
  source: 'library'
  enabled: boolean
  priority: number
}

const isComponent = ({ type }: SceneNode) => type === 'COMPONENT' || type === 'COMPONENT_SET'

/**
 * The document's components and component sets on every page whose names `accept` takes, up to
 * `limit`. Without `variants`, a component set stands for its variants, as Figma's assets list it.
 */
export function findDocumentComponents(
  { graph }: FigmaAPI,
  accept: (name: string) => boolean,
  { limit, variants }: { limit: number; variants: boolean }
): DocumentComponentResult[] {
  const isVariant = ({ parentId }: SceneNode) =>
    parentId !== null && graph.getNode(parentId)?.type === 'COMPONENT_SET'
  const found: DocumentComponentResult[] = []
  for (const page of graph.getPages(true)) {
    for (const { node } of graph.flattenTree(page.id)) {
      if (found.length >= limit) return found
      if (!isComponent(node) || !accept(node.name) || (!variants && isVariant(node))) continue
      const { id, name, type } = node
      found.push({ id, name, type, page: page.name, source: 'document' })
    }
  }
  return found
}

/** Components of the enabled libraries, when the document has a library catalog. */
export async function findLibraryComponents(
  figma: FigmaAPI,
  filter: { name?: string; libraryId?: string }
): Promise<LibraryComponentResult[]> {
  const catalog = getComponentCatalog(figma.graph)
  const offered = (await catalog?.listComponents({ ...filter, enabledOnly: true })) ?? []
  return offered.map(({ asset, ...library }) => ({
    libraryId: library.libraryId,
    libraryName: library.libraryName,
    revisionId: library.revisionId,
    assetKey: asset.key,
    ...pick(asset, ['name', 'type', 'description']),
    source: 'library',
    enabled: library.enabled,
    priority: library.priority
  }))
}

export const getComponents = defineTool({
  name: 'get_components',
  description:
    'List reusable components from the document and enabled component libraries, optionally filtered by name.',
  execution: RUN.readAsync,
  input: v.strictObject({
    name: v.optional(text('Filter by name (case-insensitive substring)')),
    source: v.optional(oneOf(['all', 'document', 'libraries'], 'Component source'), 'all'),
    library_id: v.optional(text('Filter library components by library ID')),
    limit: v.optional(number('Max results (default: 50)', { integer: true, min: 0 }))
  }),
  async execute(figma, { name, source, library_id: libraryId, limit = 50 }) {
    const wanted = name?.toLowerCase() ?? ''
    const isWanted = (candidate: string) => candidate.toLowerCase().includes(wanted)
    const libraries =
      source === 'document' ? [] : await findLibraryComponents(figma, { name, libraryId })
    const own =
      source === 'libraries'
        ? []
        : findDocumentComponents(figma, isWanted, { limit, variants: true })

    // Libraries come in the order the person ranked them, the document's own after them all.
    const ranked = [
      ...libraries.map((component) => ({ component, priority: component.priority })),
      ...own.map((component) => ({ component, priority: -1 }))
    ].sort(
      (one, other) =>
        other.priority - one.priority || one.component.name.localeCompare(other.component.name)
    )
    const components = ranked.slice(0, limit).map(({ component }) => component)
    return { count: components.length, components }
  }
})
