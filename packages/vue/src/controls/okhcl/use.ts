import { reactive } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import type { ColorFieldFormat } from '#vue/controls/color-model/types'
import { createPaintOkHCL, type PaintKind } from '#vue/controls/okhcl/paint'
import { useEditor } from '#vue/editor/context'

const FIELD_OPTIONS = [
  { value: 'rgb' as const, label: 'RGB' },
  { value: 'hsl' as const, label: 'HSL' },
  { value: 'hsb' as const, label: 'HSB' },
  { value: 'okhcl' as const, label: 'OkHCL' }
]

/** Reads and edits the OkHCL colors of fills and strokes, and the format their fields show. */
export function useOkHCL() {
  const editor = useEditor()
  const formats = reactive(new Map<string, ColorFieldFormat>())
  const paints = {
    fill: createPaintOkHCL(editor, 'fill', formats),
    stroke: createPaintOkHCL(editor, 'stroke', formats)
  }

  return {
    fieldOptions: FIELD_OPTIONS,
    getFieldFormat: (node: SceneNode | null, index: number, kind: PaintKind): ColorFieldFormat =>
      node ? paints[kind].format(node, index) : 'rgb',
    getFillOkHCLColor: paints.fill.color,
    getFillPreviewInfo: paints.fill.preview,
    setFillFieldFormat: paints.fill.setFormat,
    updateFillOkHCL: paints.fill.update,
    getStrokeOkHCLColor: paints.stroke.color,
    getStrokePreviewInfo: paints.stroke.preview,
    setStrokeFieldFormat: paints.stroke.setFormat,
    updateStrokeOkHCL: paints.stroke.update
  }
}
