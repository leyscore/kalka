import * as v from 'valibot'

import type { CharacterStyleOverride } from '@kalka/scene-graph'
import { parseColor } from '@kalka/scene-graph/color'

import { styleToWeight } from '#core/text/fonts'
import { applyStyleToRange } from '#core/text/style-runs'
import { number, oneOf, text } from '#core/tools/input'
import { layerTool, setLayerProperties } from '#core/tools/layer-tool'
import { withStoredLayer, writeLayer } from '#core/tools/layers'
import { solidPaint } from '#core/tools/paint'

import { TEXT_RESIZE_MODES, WRITING_DIRECTIONS } from './layout-properties'

export const setText = layerTool({
  name: 'set_text',
  description: 'Set text content of a text node.',
  changes: 'properties',
  input: { text: text('Text content') },
  run(layer, { id, text: characters }) {
    layer.characters = characters
    return { id, text: characters }
  }
})

const fontInputs = {
  family: v.optional(text('Font family name')),
  size: v.optional(number('Font size', { min: 1 }))
}

export const setFont = layerTool({
  name: 'set_font',
  description: 'Set font properties of a text node.',
  changes: 'properties',
  input: {
    ...fontInputs,
    style: v.optional(text('Font style (e.g. "Bold", "Regular", "Bold Italic")'))
  },
  run(layer, { id, family, size, style }) {
    if (size !== undefined) layer.fontSize = size
    if (family || style) {
      const current = layer.fontName
      layer.fontName = { family: family ?? current.family, style: style ?? current.style }
    }
    return { id, fontName: layer.fontName, fontSize: layer.fontSize }
  }
})

export const setFontRange = layerTool({
  name: 'set_font_range',
  description: 'Set font properties for a text range.',
  changes: 'properties',
  input: {
    start: number('Start character index', { min: 0 }),
    end: number('End character index', { min: 0 }),
    ...fontInputs,
    style: v.optional(text('Font style')),
    color: v.optional(text('Text color (hex)'))
  },
  run(_layer, { id, start, end, family, size, style, color }, figma) {
    const look: CharacterStyleOverride = {
      ...(family && { fontFamily: family }),
      ...(size && { fontSize: size }),
      ...(style && { fontWeight: styleToWeight(style) }),
      ...(style && /italic/i.test(style) && { italic: true }),
      ...(color && { fills: [solidPaint(parseColor(color))] })
    }
    return withStoredLayer(figma, id, ({ styleRuns, text: { length } }) => {
      const restyled = applyStyleToRange(styleRuns, start, end, look, length)
      writeLayer(figma.graph, id, { styleRuns: restyled })
      return { id, range: { start, end } }
    })
  }
})

export const setTextResize = layerTool({
  name: 'set_text_resize',
  description: 'Choose how the box of a text layer follows its text.',
  changes: 'properties',
  input: { mode: oneOf(TEXT_RESIZE_MODES, 'What the box does when the text changes') },
  run(layer, { id, mode }) {
    layer.textAutoResize = mode
    return { id, textAutoResize: mode }
  }
})

export const setTextProperties = layerTool({
  name: 'set_text_properties',
  description:
    'Change how a text layer lays its text out: alignment, resizing, writing direction, underline or strikethrough.',
  changes: 'properties',
  id: 'Text node ID',
  input: {
    align_horizontal: v.optional(
      oneOf(['LEFT', 'CENTER', 'RIGHT', 'JUSTIFIED'], 'Horizontal text alignment')
    ),
    align_vertical: v.optional(oneOf(['TOP', 'CENTER', 'BOTTOM'], 'Vertical text alignment')),
    auto_resize: v.optional(oneOf(TEXT_RESIZE_MODES, 'Text auto-resize mode')),
    direction: v.optional(oneOf(WRITING_DIRECTIONS, 'Text direction')),
    text_decoration: v.optional(oneOf(['NONE', 'UNDERLINE', 'STRIKETHROUGH'], 'Text decoration'))
  },
  run(layer, args) {
    if (layer.type !== 'TEXT') return { error: `Node "${args.id}" is not a TEXT node` }
    const updated = setLayerProperties(layer, args, {
      align_horizontal: 'textAlignHorizontal',
      align_vertical: 'textAlignVertical',
      auto_resize: 'textAutoResize',
      direction: 'textDirection',
      text_decoration: 'textDecoration'
    })
    return { id: args.id, updated }
  }
})
