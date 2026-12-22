import * as v from 'valibot'

import { behaviourSpecSchema } from '@kalka/scene-graph'

import { KalkaAPI } from '#core/kalka-api'
import { text } from '#core/tools/input'
import { reporting } from '#core/tools/layers'
import { defineTool, RUN } from '#core/tools/schema'

export const setBehaviour = defineTool({
  name: 'set_behaviour',
  description:
    'Make a main component or component set behave as a Reka UI control in preview and code, ' +
    'naming its own properties and slots: e.g. { kind: "switch", values: { value: "State" }, ' +
    'parts: { thumb: "Thumb" }, states: "Interaction" }. Variant on/off values are guessed from ' +
    'names like On and Off unless given as { property, on, off }. Pass null to remove it. ' +
    'Returns the behaviour and the required values and parts still missing; get_behaviour lists ' +
    'every kind with its values and parts.',
  execution: RUN.edit,
  input: v.strictObject({
    id: text('Main component or component set ID; a variant uses its set'),
    behaviour: v.pipe(
      v.nullable(behaviourSpecSchema),
      v.description('The behaviour by property and slot names, or null to remove it')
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
    'Read the behaviour of a main component, component set, or variant by property and slot ' +
    'names, with the required values and parts still missing. Without an ID, list every ' +
    'behaviour kind with the values and parts it binds.',
  execution: RUN.read,
  input: v.strictObject({ id: v.optional(text('Component, set, or variant ID')) }),
  execute(figma, { id }) {
    const api = new KalkaAPI(figma)
    if (!id) return { kinds: api.behaviourKinds }
    return reporting(() => api.getBehaviour(id)?.toJSON() ?? { behaviour: null })
  }
})

export const createSlot = defineTool({
  name: 'create_slot',
  description:
    'Make a frame inside a main component a slot, as Create slot does: instances can then hold ' +
    'their own content in it, and a behaviour can bind it as a part. Returns the slot name.',
  execution: RUN.edit,
  input: v.strictObject({ id: text('Frame ID inside a main component') }),
  execute: (figma, { id }) => reporting(() => ({ slot: new KalkaAPI(figma).createSlot(id) }))
})
