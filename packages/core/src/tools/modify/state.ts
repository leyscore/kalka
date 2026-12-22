import { flag, oneOf } from '#core/tools/input'
import { layerTool } from '#core/tools/layer-tool'

import { STROKE_ALIGNMENTS } from './paint'

const BLEND_MODES =
  'NORMAL DARKEN MULTIPLY COLOR_BURN LIGHTEN SCREEN COLOR_DODGE OVERLAY SOFT_LIGHT HARD_LIGHT DIFFERENCE EXCLUSION HUE SATURATION COLOR LUMINOSITY'.split(
    ' '
  )

export const setVisible = layerTool({
  name: 'set_visible',
  description: 'Set visibility of a node.',
  changes: 'properties',
  input: { value: flag('Visible (true/false)') },
  run(layer, { id, value }) {
    layer.visible = value
    return { id, visible: value }
  }
})

export const setLocked = layerTool({
  name: 'set_locked',
  description: 'Set locked state of a node.',
  changes: 'properties',
  input: { value: flag('Locked (true/false)') },
  run(layer, { id, value }) {
    layer.locked = value
    return { id, locked: value }
  }
})

export const setBlend = layerTool({
  name: 'set_blend',
  description: 'Set blend mode of a node.',
  changes: 'properties',
  input: { mode: oneOf(BLEND_MODES, 'Blend mode') },
  run(layer, { id, mode }) {
    layer.blendMode = mode
    return { id, blendMode: mode }
  }
})

export const setStrokeAlign = layerTool({
  name: 'set_stroke_align',
  description: 'Set stroke alignment of a node.',
  changes: 'properties',
  input: { align: oneOf(STROKE_ALIGNMENTS, 'Stroke alignment') },
  run(layer, { id, align }) {
    layer.strokeAlign = align
    return { id, strokeAlign: align }
  }
})
