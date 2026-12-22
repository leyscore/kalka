import * as v from 'valibot'

import {
  FRESH_CATEGORIES,
  FRESH_LIBRARY_ID,
  FRESH_LIBRARY_NAME,
  searchFreshComponents
} from '#core/library/fresh'
import { insertFreshComponent } from '#core/library/fresh/insert'
import { getComponentCatalog } from '#core/tools/component-catalog'
import { flag, insertIndexInput, number, oneOf, positionInputs, text } from '#core/tools/input'
import { reportingAsync } from '#core/tools/layers'
import { RUN, defineTool } from '#core/tools/schema'

/** How the agent should treat what a search returns; the design guide says the same at length. */
const TOOLBOX_NOTE =
  'An optional toolbox, not a template: use one or two where they serve the idea of the page (its strong moment), then adapt them with properties, the document variables, or by writing your own HTML from the html field. Skip them when nothing fits.'

export const listLibraries = defineTool({
  name: 'list_libraries',
  description: 'List the component libraries this document can use.',
  execution: RUN.readAsync,
  exposure: { webmcp: false },
  input: v.strictObject({}),
  async execute({ graph }) {
    const catalog = getComponentCatalog(graph)
    const libraries = catalog ? await catalog.listLibraries() : []
    return { libraries, count: libraries.length }
  }
})

export const searchLibraryComponents = defineTool({
  name: 'search_library_components',
  description: `Search Kalka Fresh, the built-in library of design-forward components (live shader backgrounds, headline effects, glass and paper cards, buttons, hero devices, separators), by intent such as "animated background for a tech landing" or "playful stamp next to the headline". Returns the best matches with their variants, text properties, source and licence; insert one with insert_library_component (library_id "${FRESH_LIBRARY_ID}"). Colours follow the document variables ground, ink, accent, muted and line. ${TOOLBOX_NOTE}`,
  execution: RUN.read,
  input: v.strictObject({
    query: text('What the component is for, in a few words; empty lists the whole library'),
    category: v.optional(oneOf(FRESH_CATEGORIES, 'Only this category')),
    limit: v.optional(number('Most results', { integer: true, min: 1, max: 30 })),
    include_html: v.optional(
      flag("Add each match's HTML, to adapt and write with write_html instead")
    )
  }),
  execute: (_figma, args) => {
    const components = searchFreshComponents(args.query, {
      category: args.category,
      limit: args.limit,
      includeHTML: args.include_html
    })
    return {
      library: { id: FRESH_LIBRARY_ID, name: FRESH_LIBRARY_NAME },
      count: components.length,
      components,
      note: TOOLBOX_NOTE
    }
  }
})

const VariantValues = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.string()))

function readVariantValues(json: string | undefined): Record<string, string> | undefined {
  if (!json) return undefined
  const { success, output } = v.safeParse(VariantValues, json)
  if (success) return output
  throw new TypeError('variant_values must be a JSON object of strings')
}

export const insertLibraryComponent = defineTool({
  name: 'insert_library_component',
  description: `Insert a reusable component from a library by stable library and asset identity. Components of Kalka Fresh (library_id "${FRESH_LIBRARY_ID}", found with search_library_components) need no setup: the library is enabled in the document as they are placed, and properties sets their variant and text values by name, such as { "State": "Hover", "Label": "Book a table" }.`,

  execution: RUN.editAsync,
  input: v.strictObject({
    library_id: text('Library ID'),
    revision_id: v.optional(text('Pinned revision ID')),
    asset_key: text('Stable asset key'),
    parent_id: v.optional(text('Optional parent node ID')),
    insert_index: insertIndexInput,
    x: v.optional(positionInputs.x),
    y: v.optional(positionInputs.y),
    variant_values: v.optional(text('Optional JSON object of variant property values')),
    properties: v.optional(
      v.pipe(
        v.record(v.string(), v.string()),
        v.description('Variant and text property values by name (Kalka Fresh components)')
      )
    )
  }),
  async execute(figma, args) {
    const { library_id: libraryId, asset_key: assetKey, parent_id: parentId, x, y } = args
    const variantValues = readVariantValues(args.variant_values)
    if (libraryId === FRESH_LIBRARY_ID) {
      const properties = { ...variantValues, ...args.properties }
      return reportingAsync(() =>
        insertFreshComponent(figma, {
          assetKey,
          parentId,
          insertIndex: args.insert_index,
          x,
          y,
          properties
        })
      )
    }
    const catalog = getComponentCatalog(figma.graph)
    if (!catalog) throw new Error('No component library catalog is configured')
    const revisionId = args.revision_id
    const placed = { libraryId, revisionId, assetKey, parentId, x, y, variantValues }
    return catalog.insertComponent(placed)
  }
})
