<script setup lang="ts">
import { computed, shallowRef } from 'vue'

import { createEditor } from '@kalka/core/editor'

import { createKalkaBindingProvider } from '#vue/controls/binding-provider/kalka'
import { prepareModeEdit } from '#vue/controls/binding-provider/mode-edit'
import type { BindingTarget } from '#vue/controls/binding-provider/types'
import BindableValueRoot from '#vue/primitives/BindableValue/BindableValueRoot.vue'

const editor = createEditor()
const { graph } = editor
const [page] = graph.getPages()

const spacing = graph.createCollection('Spacing')
const space = graph.createVariable('Space', 'FLOAT', spacing.id, 8)
const MODES = [
  { id: 'large', name: 'Large', value: 8 },
  { id: 'untouched', name: 'Untouched', value: 40 }
]
for (const { id, name, value } of MODES) {
  graph.addMode(spacing.id, id, name)
  editor.updateVariableValue(space.id, id, value)
}

/** A frame whose width follows the variable, in the collection's default mode or another. */
function frameIn(mode?: string) {
  const variableModes = mode ? { [spacing.id]: mode } : {}
  const { id } = graph.createNode('FRAME', page.id, { variableModes })
  editor.bindVariable(id, 'width', space.id)
  return id
}
const inDefault = frameIn()
const inLarge = frameIn('large')
const inUntouched = frameIn('untouched')

const widths = (...ids: string[]) => ids.map((nodeId): BindingTarget => ({ nodeId, path: 'width' }))
const targets = shallowRef(widths(inDefault, inDefault, inLarge))

const revision = shallowRef(0)
const provider = createKalkaBindingProvider(
  editor,
  {
    type: 'FLOAT',
    resolve: (owner, id, target) => {
      if (!target) return owner.resolveNumberVariable(id)
      return owner.graph.resolveNumberVariableForNode(target.nodeId, id)
    },
    prepareEdit: (owner, id, target) =>
      prepareModeEdit(owner, id, target, () =>
        owner.graph.resolveNumberVariableForNode(target.nodeId, id)
      )
  },
  revision
)

/** Every value of the variable by mode, as the end-to-end tests read them. */
const modeValues = computed(() => {
  void revision.value
  return JSON.stringify(editor.getVariable(space.id)?.valuesByMode ?? null)
})

/** Runs a step and shows what it left in the document. */
function then(step: () => unknown) {
  step()
  revision.value++
}

const removeVariable = () => graph.variables.delete(space.id)

/** What a selection and a mode changed in the middle of an edit look like. */
function moveAway() {
  graph.updateNode(inLarge, { variableModes: {} })
  targets.value = widths(inUntouched)
}
</script>

<template>
  <BindableValueRoot
    v-slot="{ actions, bindingId, state }"
    policy="edit-variable"
    :value="8"
    :provider
    :targets
  >
    <div class="flex flex-wrap gap-2 bg-panel p-4 text-surface">
      <button @click="actions.beginMutation('edit')">Begin edit</button>
      <button @click="then(() => actions.applyValue(12))">Set 12</button>
      <button @click="then(moveAway)">Change selection and mode</button>
      <button @click="then(() => actions.applyValue(20))">Set 20</button>
      <button @click="then(actions.cancelMutation)">Cancel</button>
      <button @click="actions.commitMutation()">Commit</button>
      <button @click="then(() => editor.undo.undo())">Undo</button>
      <button @click="then(removeVariable)">Remove variable definition</button>
      <button @click="then(actions.unbind)">Detach</button>
      <output aria-label="Binding state">{{ state }}</output>
      <output aria-label="Binding identity">{{ bindingId }}</output>
      <output aria-label="Mode values">{{ modeValues }}</output>
    </div>
  </BindableValueRoot>
</template>
