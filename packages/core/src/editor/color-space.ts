import { pick } from 'es-toolkit'

import type { DocumentColorSpace, Fill, SceneNode } from '@kalka/scene-graph'
import { resolveOkHCLForPreview, rgbaToOkHCL } from '@kalka/scene-graph/color'
import type { Color } from '@kalka/scene-graph/primitives'

import type { EditorContext } from './types'

export type DocumentColorProfileMode = 'assign' | 'convert'

/** The node fields a color space conversion rewrites. */
const COLOR_FIELDS = ['fills', 'strokes', 'effects', 'styleRuns'] as const
type ColorFields = Pick<SceneNode, (typeof COLOR_FIELDS)[number]>

/** The layer's paints and effects with every color taken through `convert`. */
function convertColors(node: SceneNode, convert: (color: Color) => Color): ColorFields {
  const paint = <P extends Fill>(source: P): P => {
    if (source.type === 'SOLID') return { ...source, color: convert(source.color) }
    if (!source.gradientStops) return source
    const gradientStops = source.gradientStops.map((stop) => ({
      ...stop,
      color: convert(stop.color)
    }))
    return { ...source, gradientStops }
  }
  return structuredClone({
    fills: node.fills.map(paint),
    strokes: node.strokes.map(paint),
    effects: node.effects.map((effect) => ({ ...effect, color: convert(effect.color) })),
    styleRuns: node.styleRuns.map((run) =>
      run.style.fills ? { ...run, style: { ...run.style, fills: run.style.fills.map(paint) } } : run
    )
  })
}

export function createColorSpaceActions(ctx: EditorContext) {
  function applyColorSpace(colorSpace: DocumentColorSpace) {
    ctx.graph.documentColorSpace = colorSpace
    ctx.emitEditorEvent('document:color-space-changed', colorSpace)
    ctx.requestRender()
  }

  /** Every layer that has a color, with its colors before and after the conversion. */
  function planConversion(documentColorSpace: DocumentColorSpace) {
    const convert = (color: Color) =>
      resolveOkHCLForPreview(rgbaToOkHCL(color), { documentColorSpace }).color
    const plan: { id: string; before: ColorFields; after: ColorFields }[] = []
    for (const node of ctx.graph.getAllNodes()) {
      if (COLOR_FIELDS.every((field) => node[field].length === 0)) continue
      const before = structuredClone(pick(node, COLOR_FIELDS))
      plan.push({ id: node.id, before, after: convertColors(node, convert) })
    }
    return plan
  }

  /** Assigns the document a color space, or converts its colors into it; one undo step either way. */
  function setDocumentColorSpace(
    colorSpace: DocumentColorSpace,
    mode: DocumentColorProfileMode = 'assign'
  ) {
    const previous = ctx.graph.documentColorSpace
    if (previous === colorSpace) return
    const converting = mode === 'convert'
    const plan = converting ? planConversion(colorSpace) : []
    const apply = (state: 'before' | 'after') => {
      for (const layer of plan) ctx.graph.updateNode(layer.id, structuredClone(layer[state]))
      applyColorSpace(state === 'after' ? colorSpace : previous)
    }
    apply('after')
    ctx.undo.push({
      label: converting ? 'Convert color space' : 'Assign color space',
      forward: () => apply('after'),
      inverse: () => apply('before')
    })
  }

  return { setDocumentColorSpace }
}
