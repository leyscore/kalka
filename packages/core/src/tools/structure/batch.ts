import * as v from 'valibot'

import { declarationChanges } from '#core/editor/css-writes'
import type { FigmaAPI, FigmaNodeProxy } from '#core/figma-api'
import { findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'
import { text, toolNumber } from '#core/tools/input'
import { setLayerProperties } from '#core/tools/layer-tool'
import { notFound, type ToolFailure } from '#core/tools/layers'
import {
  CROSS_AXIS_ALIGNMENTS,
  DIRECTIONS,
  LAYOUT_CHILD_PROPERTIES,
  LAYOUT_PROPERTIES,
  MAIN_AXIS_ALIGNMENTS,
  SIZINGS,
  TEXT_RESIZE_MODES
} from '#core/tools/modify/layout-properties'
import { defineTool, RUN } from '#core/tools/schema'

const distance = v.optional(toolNumber(v.pipe(v.number(), v.minValue(0))))

/** Every prop an operation may set; anything else rejects the whole batch. */
const LayerChanges = v.strictObject({
  spacing: distance,
  padding: distance,
  padding_horizontal: distance,
  padding_vertical: distance,
  align: v.optional(v.picklist(MAIN_AXIS_ALIGNMENTS)),
  counter_align: v.optional(v.picklist(CROSS_AXIS_ALIGNMENTS)),
  sizing_horizontal: v.optional(v.picklist(SIZINGS)),
  sizing_vertical: v.optional(v.picklist(SIZINGS)),
  grow: distance,
  name: v.optional(v.string()),
  visible: v.optional(v.boolean()),
  corner_radius: distance,
  opacity: v.optional(toolNumber(v.pipe(v.number(), v.minValue(0), v.maxValue(1)))),
  auto_resize: v.optional(v.picklist(TEXT_RESIZE_MODES)),
  direction: v.optional(v.picklist(DIRECTIONS)),
  /** CSS declarations, as update_styles takes them, so many layers' fixes are one call. */
  styles: v.optional(v.record(v.string(), v.string()))
})

const Operations = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.strictObject({ id: v.string(), props: LayerChanges }))
)

interface Edit {
  layer: FigmaNodeProxy
  changes: v.InferOutput<typeof LayerChanges>
}

/** The edits a call asks for, or why the batch cannot run: found before anything is written. */
function readEdits(figma: FigmaAPI, operations: string): Edit[] | ToolFailure {
  const parsed = v.safeParse(Operations, operations)
  if (!parsed.success) return { error: `Invalid operations:\n${v.summarize(parsed.issues)}` }
  const edits: Edit[] = []
  for (const { id, props } of parsed.output) {
    const layer = figma.getNodeById(id)
    if (!layer) return notFound(id)
    edits.push({ layer, changes: props })
  }
  return edits
}

/** Writes CSS declarations onto a layer; the answer names the fields they changed. */
function applyStyles(
  { graph }: FigmaAPI,
  { id }: FigmaNodeProxy,
  styles: Record<string, string>
): string[] {
  const node = graph.getNode(id)
  if (!node) return []
  const changes = declarationChanges(graph, node, styles)
  const changed = Object.keys(changes)
  if (changed.length > 0) graph.updateNode(id, changes)
  return changed
}

export const batchUpdate = defineTool({
  name: 'batch_update',
  description:
    'Execute multiple modifications in one call, all or nothing: if any operation names a missing node or an invalid prop, nothing changes. ' +
    `Each operation is {id, props} where props can include: ${Object.keys(LayerChanges.entries).join(', ')}. ` +
    'styles takes CSS declarations in kebab-case as update_styles does ({"font-family":"Inter","color":"#121214"}), so fixes to many layers are one call. ' +
    'Runs all updates with one layout recompute.',
  execution: RUN.properties,
  input: v.strictObject({
    operations: text(
      'JSON array: [{"id":"0:5","props":{"spacing":8}},{"id":"0:6","props":{"sizing_horizontal":"FILL","grow":1}},{"id":"0:7","props":{"styles":{"font-size":"14px","white-space":"nowrap"}}}]'
    )
  }),
  execute(figma, { operations }) {
    const edits = readEdits(figma, operations)
    if ('error' in edits) return edits

    const results: Array<{ id: string; updated: string[] }> = []
    const styledPages = new Set<string>()
    for (const { layer, changes } of edits) {
      const { styles, ...properties } = changes
      setLayerProperties(layer, properties, {
        ...LAYOUT_PROPERTIES,
        ...LAYOUT_CHILD_PROPERTIES,
        name: 'name',
        visible: 'visible',
        corner_radius: 'cornerRadius',
        opacity: 'opacity',
        auto_resize: 'textAutoResize',
        direction: 'layoutMode'
      })
      // The caller gets back the names it used, not the properties behind them.
      const updated = Object.keys(properties)
      if (styles) {
        const styled = applyStyles(figma, layer, styles)
        const pageId = styled.length > 0 ? findPageId(figma.graph, layer.id) : null
        if (pageId) styledPages.add(pageId)
        updated.push(...styled)
      }
      if (updated.length > 0) results.push({ id: layer.id, updated })
    }
    for (const pageId of styledPages) computeAllLayouts(figma.graph, pageId)
    return { updated: results.length, ...(results.length > 0 && { results }) }
  }
})
