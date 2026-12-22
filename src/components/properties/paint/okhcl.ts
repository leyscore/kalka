import type { SceneNode } from '@kalka/scene-graph'
import type { OkHCLControls, useOkHCL } from '@kalka/vue'

/** The OkHCL side of the color picker, for one paint of the layer in front. */
export function paintOkHCL(
  controls: ReturnType<typeof useOkHCL>,
  node: SceneNode | null,
  list: 'fills' | 'strokes',
  index: number
): OkHCLControls | null {
  if (!node) return null
  const fill = list === 'fills'
  const read = fill ? controls.getFillOkHCLColor : controls.getStrokeOkHCLColor
  const preview = fill ? controls.getFillPreviewInfo : controls.getStrokePreviewInfo
  const write = fill ? controls.updateFillOkHCL : controls.updateStrokeOkHCL
  const setFormat = fill ? controls.setFillFieldFormat : controls.setStrokeFieldFormat
  return {
    ...preview(node, index),
    okhcl: read(node, index),
    fieldFormat: controls.getFieldFormat(node, index, fill ? 'fill' : 'stroke'),
    fieldOptions: controls.fieldOptions,
    setFieldFormat: (format) => setFormat(node, index, format),
    updateOkHCL: (patch) => write(node, index, patch)
  }
}
