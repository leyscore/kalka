<script setup lang="ts">
import type { BehaviourControl, BehaviourValueControl } from '@kalka/vue'

import DemoPanels from '@/components/properties/component-properties/examples/DemoPanels.vue'
import { useEventLog } from '@/components/properties/component-properties/examples/log'

import BehaviourSection from '../BehaviourSection.vue'
import type { BehaviourEdits } from '../rows'

/** A property or slot of the demo component; its id is its name in lower case. */
const property = (name: string, ...values: string[]) => ({ id: name.toLowerCase(), name, values })

const onOff = property('State', 'On', 'Off')
const size = property('Size', 'Small', 'Large')
const interaction = property('Interaction', 'Default', 'Hover', 'Pressed', 'Disabled')
const thumb = property('Thumb')
const track = property('Track')

/** An optional on/off value nothing is linked to yet. */
const unlinked = (id: string, options = [onOff]): BehaviourValueControl => ({
  id,
  options,
  propertyId: null,
  required: false,
  type: 'boolean'
})
const undrawn = (...options: (typeof onOff)[]) => ({ options, propertyId: null, values: {} })

/** Everything linked. */
const readySwitch: BehaviourControl = {
  kind: 'switch',
  missing: [],
  parts: [{ id: 'thumb', options: [thumb], propertyId: thumb.id, required: false }],
  states: {
    options: [onOff, size, interaction],
    propertyId: interaction.id,
    values: { disabled: 'Disabled', hover: 'Hover', pressed: 'Pressed', rest: 'Default' }
  },
  values: [
    {
      id: 'value',
      off: 'Off',
      on: 'On',
      options: [onOff, size],
      propertyId: onOff.id,
      required: true,
      type: 'boolean'
    },
    unlinked('disabled', [onOff, size])
  ]
}

/** One needed part is missing and the component has no slot for it. */
const partialSlider: BehaviourControl = {
  kind: 'slider',
  missing: ['thumb'],
  parts: [
    { id: 'track', options: [track], propertyId: track.id, required: true },
    { id: 'range', options: [track], propertyId: null, required: false },
    { id: 'thumb', options: [], propertyId: null, required: true }
  ],
  states: undrawn(interaction),
  values: [
    { default: 50, id: 'value', max: 100, min: 0, step: 1, type: 'number' },
    unlinked('disabled')
  ]
}

/** A plain rectangle that has just become a text area: there is nothing to link to. */
const bareTextarea: BehaviourControl = {
  kind: 'textarea',
  missing: ['value'],
  parts: [],
  states: undrawn(),
  values: [
    { id: 'value', options: [], propertyId: null, required: true, type: 'text' },
    unlinked('filled', []),
    unlinked('disabled', [])
  ]
}

const { entries, record } = useEventLog()
const edits: BehaviourEdits = {
  add: (kind) => record(`add ${kind}`),
  remove: () => record('remove'),
  bindPart: (part, slot) => record(`bind ${part} → ${slot}`),
  bindStates: (id) => record(`states → ${id}`),
  bindText: (value, id) => record(`text ${value} → ${id}`),
  bindValue: (value, id) => record(`bind ${value} → ${id}`),
  createPart: (part, name) => record(`create ${name} slot for ${part}`),
  createStates: () => record('create states'),
  createText: (value, name) => record(`create text ${name} for ${value}`),
  createVariant: (value, name) => record(`create ${name} variants for ${value}`),
  mapState: (state, value) => record(`${state} → ${value || 'default'}`),
  mapValue: (value, { off, on }) => record(`map ${value}: ${on}/${off}`),
  setNumber: (value, { max, min, step }) => record(`${value}: ${min}..${max} by ${step}`)
}
</script>

<template>
  <DemoPanels :entries="entries">
    <BehaviourSection
      v-for="(behaviour, place) in [null, bareTextarea, readySwitch, partialSlider]"
      :key="place"
      :behaviour="behaviour"
      :edits="edits"
    />
  </DemoPanels>
</template>
