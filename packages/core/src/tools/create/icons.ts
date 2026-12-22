import { partition } from 'es-toolkit/array'
import * as v from 'valibot'

import { parseColor } from '@kalka/scene-graph/color'

import { prepareSlotInsert } from '#core/figma-api/slots'
import { placeIcon } from '#core/icons'
import { number, text, textList } from '#core/tools/input'
import { reportingAsync } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

const ICON_SIZE = 24
const ICON_COLOR = '#000000'
const RESULTS_PER_QUERY = 5

const sizeInput = v.optional(number(`Icon size in pixels (default: ${ICON_SIZE})`))

/** Names no icon set had, left out of a result when every name was found. */
const missing = (names: string[]) => (names.length > 0 ? { not_found: names } : {})

export const searchIconsTool = defineTool({
  name: 'search_icons',
  description:
    'Search Iconify for icons by keyword. Accepts multiple queries — all searched in parallel. ' +
    'Returns results keyed by query.',
  exposure: { webmcp: false },
  execution: RUN.readAsync,
  capabilities: ['network:access'],
  input: v.strictObject({
    queries: textList('Search keywords (e.g. ["heart", "arrow", "settings"])'),
    limit: v.optional(number(`Max results per query (default: ${RESULTS_PER_QUERY})`)),
    prefix: v.optional(text('Filter by icon set prefix (e.g. "lucide", "mdi")'))
  }),
  execute: (figma, { queries, limit = RESULTS_PER_QUERY, prefix }) =>
    reportingAsync(async () => {
      const found = await Promise.all(
        queries.map((query) => figma.icons.search(query, { limit, prefix }))
      )
      return Object.fromEntries(
        found.map(({ icons, total }, index) => [queries[index], { icons, total }])
      )
    })
})

export const fetchIconsTool = defineTool({
  name: 'fetch_icons',
  description:
    'Pre-fetch icons from Iconify into cache. Batches by prefix (one HTTP request per set). ' +
    'Call this once with all needed icons, then use insert_icon to place them instantly. Popular ' +
    'sets: lucide (outline), mdi (filled), heroicons, tabler, solar, mingcute, ri (remix).',
  exposure: { webmcp: false },
  execution: RUN.readAsync,
  capabilities: ['network:access'],
  input: v.strictObject({
    names: textList('Icon names as prefix:name (e.g. ["lucide:heart", "lucide:home", "mdi:star"])'),
    size: sizeInput
  }),
  execute: (figma, { names, size = ICON_SIZE }) =>
    reportingAsync(async () => {
      const icons = await figma.icons.icons(names, size)
      const absent = names.filter((name) => !icons.has(name))
      return { fetched: [...icons.keys()], count: icons.size, ...missing(absent) }
    })
})

export const insertIcon = defineTool({
  name: 'insert_icon',
  description:
    'Insert one or more vector icons onto the canvas. Pass a single name or multiple names to ' +
    'batch-insert into the same parent. If already cached by fetch_icons — instant, no network ' +
    'request.',
  execution: RUN.editAsync,
  capabilities: ['document:write', 'network:access'],
  input: v.strictObject({
    names: v.optional(
      textList(
        'Icon names as prefix:name (e.g. ["lucide:heart"] or ["lucide:heart","lucide:home","lucide:star"])'
      )
    ),
    name: v.optional(text('Single icon name (shorthand for names with one icon)')),
    size: sizeInput,
    color: v.optional(text(`Icon color hex (replaces currentColor). Default: ${ICON_COLOR}`)),
    parent_id: v.optional(text('Parent node ID for all icons'))
  }),
  async execute(
    figma,
    { name: single, names = single ? [single] : [], size = ICON_SIZE, ...args }
  ) {
    if (names.length === 0) return { error: 'Provide "names" (array) or "name" (string)' }
    const color = parseColor(args.color ?? ICON_COLOR)
    const icons = await reportingAsync(() => figma.icons.icons(names, size))
    if ('error' in icons) return icons

    const [drawable, absent] = partition(names, (name) => !!icons.get(name)?.paths.length)
    const parent = args.parent_id ?? figma.currentPage.id
    prepareSlotInsert(figma.graph, parent)
    const inserted = drawable.flatMap((name) => {
      const icon = icons.get(name)
      if (!icon) return []
      const frame = placeIcon(figma.graph, parent, icon, { size, color })
      return [{ id: frame.id, name: frame.name, icon: name }]
    })
    // One icon asked for by itself is answered as any other single layer is.
    if (single && inserted.length === 1)
      return { id: inserted[0].id, name: inserted[0].name, type: 'FRAME' }
    return { inserted, ...missing(absent) }
  }
})
