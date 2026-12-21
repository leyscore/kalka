import * as v from 'valibot'

import { number } from '#core/tools/input'
import { layerTool, setLayerProperties } from '#core/tools/layer-tool'

const atLeastZero = (about: string) => v.optional(number(about, { min: 0 }))

export const setRotation = layerTool({
  name: 'set_rotation',
  description: 'Set rotation angle of a node in degrees.',
  changes: 'properties',
  input: { angle: number('Rotation angle in degrees') },
  run(layer, { id, angle }) {
    layer.rotation = angle
    return { id, rotation: angle }
  }
})

export const setOpacity = layerTool({
  name: 'set_opacity',
  description: 'Set opacity of a node (0-1).',
  changes: 'properties',
  input: { value: number('Opacity (0-1)', { min: 0, max: 1 }) },
  run(layer, { id, value }) {
    layer.opacity = value
    return { id, opacity: value }
  }
})

export const setRadius = layerTool({
  name: 'set_radius',
  description: 'Set corner radius. Use individual corners for independent values.',
  changes: 'properties',
  input: {
    radius: atLeastZero('Corner radius for all corners'),
    top_left: atLeastZero('Top-left radius'),
    top_right: atLeastZero('Top-right radius'),
    bottom_right: atLeastZero('Bottom-right radius'),
    bottom_left: atLeastZero('Bottom-left radius')
  },
  run(layer, args) {
    setLayerProperties(layer, args, {
      radius: 'cornerRadius',
      top_left: 'topLeftRadius',
      top_right: 'topRightRadius',
      bottom_right: 'bottomRightRadius',
      bottom_left: 'bottomLeftRadius'
    })
    const { cornerRadius, topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius } =
      layer
    // Corners that differ leave the layer without one radius to report.
    return typeof cornerRadius === 'number'
      ? { id: args.id, cornerRadius }
      : { id: args.id, topLeftRadius, topRightRadius, bottomRightRadius, bottomLeftRadius }
  }
})

export const setMinMax = layerTool({
  name: 'set_minmax',
  description: 'Set min/max width and height constraints on a node.',
  changes: 'properties',
  input: {
    min_width: atLeastZero('Minimum width'),
    max_width: atLeastZero('Maximum width'),
    min_height: atLeastZero('Minimum height'),
    max_height: atLeastZero('Maximum height')
  },
  run(layer, args) {
    setLayerProperties(layer, args, {
      min_width: 'minWidth',
      max_width: 'maxWidth',
      min_height: 'minHeight',
      max_height: 'maxHeight'
    })
    const { minWidth, maxWidth, minHeight, maxHeight } = layer
    return { id: args.id, minWidth, maxWidth, minHeight, maxHeight }
  }
})
