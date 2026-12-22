import * as v from 'valibot'

import { nodeIdInput, text } from '#core/tools/input'
import { notFound, reporting } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

/** The fields a variable can stand behind, written once for the tools that bind and unbind. */
const BINDABLE_FIELDS =
  'For fills/strokes use indexed format: "fills/0/color", "strokes/0/color". For FLOAT scalars: ' +
  '"opacity", "width", "height", "cornerRadius", "fontSize", "letterSpacing", "lineHeight", ' +
  '"itemSpacing", "strokeWeight", "paddingLeft/Right/Top/Bottom", "counterAxisSpacing", ' +
  '"rotation", "x", "y", "minWidth", "maxWidth", "minHeight", "maxHeight", "topLeftRadius", ' +
  '"topRightRadius", "bottomLeftRadius", "bottomRightRadius", "borderTopWeight", ' +
  '"borderBottomWeight", "borderLeftWeight", "borderRightWeight", "gridRowGap", ' +
  '"gridColumnGap". For effects use indexed format: "effects/0/color" (COLOR), ' +
  '"effects/0/radius", "effects/0/spread", "effects/0/offsetX", "effects/0/offsetY" (FLOAT). ' +
  'For STRING: "fontFamily". For BOOLEAN: "visible".'

export const bindVariable = defineTool({
  name: 'bind_variable',
  description:
    'Bind a variable to a node property. For fills/strokes color bindings use indexed format like "fills/0/color".',
  execution: RUN.properties,
  input: v.strictObject({
    node_id: nodeIdInput,
    field: text(`Property field path. ${BINDABLE_FIELDS}`),
    variable_id: text('Variable ID')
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
  description: 'Remove a variable binding from a node property.',
  execution: RUN.properties,
  input: v.strictObject({
    node_id: nodeIdInput,
    field: text(`Property field path to unbind. ${BINDABLE_FIELDS}`)
  }),
  execute(figma, { node_id: id, field }) {
    // Bindings are read from the stored layer: the Figma API's view of it leaves them out.
    const layer = figma.graph.getNode(id)
    if (!layer) return notFound(id)
    if (!layer.boundVariables[field]) {
      return { error: `No binding found for field "${field}" on node "${id}"` }
    }
    figma.unbindVariable(id, field)
    return { unbound: true, node_id: id, field }
  }
})
