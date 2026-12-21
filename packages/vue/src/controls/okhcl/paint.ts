import { BLACK } from '@kalka/core/constants'
import type { Editor } from '@kalka/core/editor'
import type { SceneNode } from '@kalka/scene-graph'
import {
  getFillOkHCL,
  getStrokeOkHCL,
  resolveOkHCLForPreview,
  rgbaToOkHCL,
  setNodeFillOkHCL,
  setNodeStrokeOkHCL
} from '@kalka/scene-graph/color'
import type { OkHCLColor } from '@kalka/scene-graph/color'

import type { ColorFieldFormat } from '#vue/controls/color-model/types'

/** Where each kind of paint sits on a layer, and how its OkHCL color is read and stored. */
const PAINTS = {
  fill: { list: 'fills', read: getFillOkHCL, write: setNodeFillOkHCL },
  stroke: { list: 'strokes', read: getStrokeOkHCL, write: setNodeStrokeOkHCL }
} as const

export type PaintKind = keyof typeof PAINTS

/** The OkHCL color of a layer's paints of one kind, kept beside the RGB one it is drawn with. */
export function createPaintOkHCL(
  editor: Editor,
  kind: PaintKind,
  formats: Map<string, ColorFieldFormat>
) {
  const { list, read, write } = PAINTS[kind]
  const formatKey = (node: SceneNode, index: number) => `${kind}:${node.id}:${index}`

  const color = (node: SceneNode | null, index: number): OkHCLColor | null =>
    (node && read(node, index)?.color) ?? null

  function store(node: SceneNode, index: number, patch: Partial<OkHCLColor>, label: string) {
    // Colours are stored in the document's profile, so both directions use it.
    const { documentColorSpace } = editor.graph
    const current =
      color(node, index) ?? rgbaToOkHCL(node[list][index]?.color ?? BLACK, documentColorSpace)
    const changes = write(node, index, { ...current, ...patch }, documentColorSpace)
    editor.updateNodeWithUndo(node.id, changes, label)
  }

  return {
    color,
    update: (node: SceneNode, index: number, patch: Partial<OkHCLColor>) =>
      store(node, index, patch, `Change ${kind} OkHCL`),
    preview: (node: SceneNode | null, index: number) => {
      const { documentColorSpace } = editor.graph
      const okhcl = color(node, index)
      if (!okhcl) return { previewColorSpace: documentColorSpace, clipped: false }
      const { clipped, targetSpace } = resolveOkHCLForPreview(okhcl, { documentColorSpace })
      return { previewColorSpace: targetSpace, clipped }
    },
    /** The format picked for the paint's fields, or the one it is stored in. */
    format: (node: SceneNode, index: number): ColorFieldFormat =>
      formats.get(formatKey(node, index)) ?? (read(node, index) ? 'okhcl' : 'rgb'),
    setFormat: (node: SceneNode, index: number, format: ColorFieldFormat) => {
      formats.set(formatKey(node, index), format)
      if (format === 'okhcl') store(node, index, {}, `Update ${kind} color model`)
    }
  }
}
