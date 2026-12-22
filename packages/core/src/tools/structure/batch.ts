import * as v from 'valibot'

import { layoutSizingError, type SceneGraph } from '@kalka/scene-graph'

import { declarationChanges } from '#core/editor/css-writes'
import type { FigmaNodeProxy } from '#core/figma-api'
import { findPageId } from '#core/io/subgraph'
import { computeAllLayouts } from '#core/layout'
import { toolNumber } from '#core/tools/input'
import { writeLayer } from '#core/tools/layers'
import { defineTool, nodeNotFound } from '#core/tools/schema'

const nonNegative = () => toolNumber(v.pipe(v.number(), v.minValue(0)))

/** Every prop an operation may set; anything else rejects the whole batch. */
const batchPropsSchema = v.strictObject({
  spacing: v.optional(nonNegative()),
  padding: v.optional(nonNegative()),
  padding_horizontal: v.optional(nonNegative()),
  padding_vertical: v.optional(nonNegative()),
  align: v.optional(v.picklist(['MIN', 'CENTER', 'MAX', 'SPACE_BETWEEN'])),
  counter_align: v.optional(v.picklist(['MIN', 'CENTER', 'MAX', 'STRETCH'])),
  sizing_horizontal: v.optional(v.picklist(['FIXED', 'HUG', 'FILL'])),
  sizing_vertical: v.optional(v.picklist(['FIXED', 'HUG', 'FILL'])),
  grow: v.optional(nonNegative()),
  name: v.optional(v.string()),
  visible: v.optional(v.boolean()),
  corner_radius: v.optional(nonNegative()),
  opacity: v.optional(toolNumber(v.pipe(v.number(), v.minValue(0), v.maxValue(1)))),
  auto_resize: v.optional(v.picklist(['NONE', 'WIDTH_AND_HEIGHT', 'HEIGHT', 'TRUNCATE'])),
  direction: v.optional(v.picklist(['HORIZONTAL', 'VERTICAL'])),
  /** CSS declarations, as update_styles takes them, so many layers' fixes are one call. */
  styles: v.optional(v.record(v.string(), v.string()))
})
type BatchProps = v.InferOutput<typeof batchPropsSchema>

const batchOpsSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.strictObject({ id: v.string(), props: batchPropsSchema }))
)
type BatchOp = v.InferOutput<typeof batchOpsSchema>[number]

/** The operations a call names, or every problem with them. */
function parseOperations(operations: string): BatchOp[] | { error: string } {
  const result = v.safeParse(batchOpsSchema, operations)
  if (result.success) return result.output
  return { error: `Invalid operations:\n${v.summarize(result.issues)}` }
}

/**
 * Why a layer refuses the sizing asked, before anything is written. A batch that also makes a
 * layer auto layout can change the answer, so only the setter judges that one.
 */
function sizingProblem(graph: SceneGraph, id: string, props: BatchProps): string | undefined {
  const node = graph.getNode(id)
  if (!node) return undefined
  for (const sizing of [props.sizing_horizontal, props.sizing_vertical]) {
    const problem = sizing && layoutSizingError(graph, node, sizing)
    if (problem) return `"${node.name}" (${id}) cannot be ${sizing}: ${problem}. Nothing changed.`
  }
  return undefined
}

function applyBatchProps(node: FigmaNodeProxy, props: BatchProps): void {
  if (props.spacing !== undefined) node.itemSpacing = props.spacing
  if (props.padding !== undefined) {
    node.paddingTop = props.padding
    node.paddingRight = props.padding
    node.paddingBottom = props.padding
    node.paddingLeft = props.padding
  }
  if (props.padding_horizontal !== undefined) {
    node.paddingLeft = props.padding_horizontal
    node.paddingRight = props.padding_horizontal
  }
  if (props.padding_vertical !== undefined) {
    node.paddingTop = props.padding_vertical
    node.paddingBottom = props.padding_vertical
  }
  if (props.align !== undefined) node.primaryAxisAlignItems = props.align
  if (props.counter_align !== undefined) node.counterAxisAlignItems = props.counter_align
  if (props.sizing_horizontal !== undefined) node.layoutSizingHorizontal = props.sizing_horizontal
  if (props.sizing_vertical !== undefined) node.layoutSizingVertical = props.sizing_vertical
  if (props.grow !== undefined) node.layoutGrow = props.grow
  if (props.name !== undefined) node.name = props.name
  if (props.visible !== undefined) node.visible = props.visible
  if (props.corner_radius !== undefined) node.cornerRadius = props.corner_radius
  if (props.opacity !== undefined) node.opacity = props.opacity
  if (props.auto_resize !== undefined) node.textAutoResize = props.auto_resize
  if (props.direction !== undefined) node.layoutMode = props.direction
}

export const batchUpdate = defineTool({
  name: 'batch_update',

  description:
    'Execute multiple modifications in one call, all or nothing: if any operation names a missing node or an invalid prop, nothing changes. ' +
    `Each operation is {id, props} where props can include: ${Object.keys(batchPropsSchema.entries).join(', ')}. ` +
    'styles takes CSS declarations in kebab-case as update_styles does ({"font-family":"Inter","color":"#121214"}), so fixes to many layers are one call. ' +
    'Runs all updates with one layout recompute.',
  execution: { kind: 'sync', mutation: 'properties' },
  input: v.strictObject({
    operations: v.pipe(
      v.string(),
      v.description(
        'JSON array: [{"id":"0:5","props":{"spacing":8}},{"id":"0:6","props":{"sizing_horizontal":"FILL","grow":1}},{"id":"0:7","props":{"styles":{"font-size":"14px","white-space":"nowrap"}}}]'
      )
    )
  }),
  execute: (figma, { operations }) => {
    const ops = parseOperations(operations)
    if (!Array.isArray(ops)) return ops

    // Find every layer before writing, so a missing one leaves the document untouched.
    const targets: Array<{ node: FigmaNodeProxy; props: BatchProps }> = []
    for (const op of ops) {
      const node = figma.getNodeById(op.id)
      if (!node) return nodeNotFound(op.id)
      targets.push({ node, props: op.props })
    }
    if (!ops.some(({ props }) => props.direction !== undefined || props.styles?.display)) {
      for (const { id, props } of ops) {
        const error = sizingProblem(figma.graph, id, props)
        if (error) return { error }
      }
    }

    // The caller knows what it asked for: the layers it reached are enough, however many they are.
    const results: Array<{ id: string }> = []
    const styledPages = new Set<string>()
    for (const { node, props } of targets) {
      const { styles, ...rest } = props
      applyBatchProps(node, rest)
      let changed = Object.keys(rest).length > 0
      if (styles) {
        const graphNode = figma.graph.getNode(node.id)
        const changes = graphNode ? declarationChanges(figma.graph, graphNode, styles) : {}
        if (Object.keys(changes).length > 0) {
          changed = true
          writeLayer(figma.graph, node.id, changes)
          const pageId = findPageId(figma.graph, node.id)
          if (pageId) styledPages.add(pageId)
        }
      }
      if (changed) results.push({ id: node.id })
    }
    for (const pageId of styledPages) computeAllLayouts(figma.graph, pageId)

    const out: Record<string, unknown> = { updated: results.length }
    if (results.length > 0) out.results = results
    return out
  }
})
