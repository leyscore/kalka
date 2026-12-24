import * as v from 'valibot'

import { nodeIdInput, text } from '#core/tools/input'
import { notFound, reporting } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

/** Number fields a variable can stand behind, by what they set. */
const NUMBER_FIELDS = {
  size: 'width, height, minWidth, maxWidth, minHeight, maxHeight',
  place: 'x, y, rotation',
  spacing:
    'itemSpacing, counterAxisSpacing, gridRowGap, gridColumnGap, paddingTop, paddingRight, paddingBottom, paddingLeft',
  corners: 'cornerRadius, topLeftRadius, topRightRadius, bottomLeftRadius, bottomRightRadius',
  borders: 'strokeWeight, borderTopWeight, borderRightWeight, borderBottomWeight, borderLeftWeight',
  text: 'fontSize, lineHeight, letterSpacing',
  look: 'opacity'
}

/** Written once for the tools that bind and unbind. */
const BINDABLE_FIELDS = [
  'Paints and effects count from 0: fills/0/color, strokes/0/color, effects/0/color.',
  'A FLOAT variable also fits effects/0/radius, spread, offsetX and offsetY, and',
  `${Object.values(NUMBER_FIELDS).join(', ')}.`,
  'A STRING one fits fontFamily, a BOOLEAN one visible.'
].join(' ')

export const bindVariable = defineTool({
  name: 'bind_variable',
  description:
    'Tie a property of a layer to a variable, so that it follows its value in every mode. The color of the first fill is the field "fills/0/color".',
  execution: RUN.properties,
  input: v.strictObject({
    variable_id: text('ID of the variable'),
    node_id: nodeIdInput,
    field: text(`What to tie to it. ${BINDABLE_FIELDS}`)
  }),
  execute(figma, binding) {
    if (!figma.getNodeById(binding.node_id)) return notFound(binding.node_id)
    if (!figma.getVariableById(binding.variable_id)) {
      return notFound(binding.variable_id, 'Variable')
    }
    return reporting(() => {
      figma.bindVariable(binding.node_id, binding.field, binding.variable_id)
      return binding
    })
  }
})

export const unbindVariable = defineTool({
  name: 'unbind_variable',
  description: 'Untie a property of a layer from its variable. It keeps the value it has.',
  execution: RUN.properties,
  input: v.strictObject({
    node_id: nodeIdInput,
    field: text(`The property to untie. ${BINDABLE_FIELDS}`)
  }),
  execute(figma, { node_id: id, field }) {
    // Bindings are read from the stored layer: the Figma API's view of it leaves them out.
    const layer = figma.graph.getNode(id)
    if (!layer) return notFound(id)
    const isBound = Boolean(layer.boundVariables[field])
    if (isBound) figma.unbindVariable(id, field)
    return isBound
      ? { unbound: true, node_id: id, field }
      : { error: `No binding found for field "${field}" on node "${id}"` }
  }
})
