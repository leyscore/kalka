import * as v from 'valibot'

import { behaviourSpecSchema } from '@kalka/scene-graph'

import { KalkaAPI } from '#core/kalka-api'
import { text } from '#core/tools/input'
import { reporting } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const setBehaviour = defineTool({
  name: 'set_behaviour',
  description:
    'Give a main component or component set a working control, a Reka UI one, in the preview and ' +
    'in code. Say which kind, and which of its own properties and slots play each role: ' +
    '{ kind: "switch", values: { value: "State" }, parts: { thumb: "Thumb" }, states: ' +
    '"Interaction" }. Variants named like On and Off are recognised; others need { property, ' +
    'on, off }. null takes the control away. The answer says what is still missing; ' +
    'get_behaviour without an ID lists the kinds and their roles.',
  execution: RUN.edit,
  input: v.strictObject({
    id: text('ID of the main component or component set; for a variant, its set is meant'),
    behaviour: v.pipe(
      v.nullable(behaviourSpecSchema),
      v.description('The control and the properties and slots it uses, or null for none')
    )
  }),
  execute: (figma, { id, behaviour: spec }) =>
    reporting(() => {
      const api = new KalkaAPI(figma)
      if (spec !== null) return api.setBehaviour(id, spec).toJSON()
      api.getBehaviour(id)?.remove()
      return { ok: true }
    })
})

export const getBehaviour = defineTool({
  name: 'get_behaviour',
  description:
    'See which control a component works as, the properties and slots it uses for that, and ' +
    'what it still lacks. Without an ID, see every kind of control there is, with the values ' +
    'and parts each one takes.',
  execution: RUN.read,
  input: v.strictObject({
    id: v.optional(text('ID of a main component, component set or variant'))
  }),
  execute(figma, { id }) {
    const api = new KalkaAPI(figma)
    if (!id) return { kinds: api.behaviourKinds }
    return reporting(() => api.getBehaviour(id)?.toJSON() ?? { behaviour: null })
  }
})

export const createSlot = defineTool({
  name: 'create_slot',
  description:
    'Turn a frame of a main component into a slot, for each instance to put its own content in. ' +
    'A control can use it as a part, under the name returned.',
  execution: RUN.edit,
  input: v.strictObject({ id: text('ID of a frame inside a main component') }),
  execute: (figma, { id }) => reporting(() => ({ slot: new KalkaAPI(figma).createSlot(id) }))
})
