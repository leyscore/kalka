<script setup lang="ts">
import { ref } from 'vue'

import { flowStartingPoints, type PrototypeStartingPoint, type SceneNode } from '@kalka/scene-graph'
import { orderKeyBetween } from '@kalka/scene-graph/order-keys'
import { usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/** A screen's flow starting point: where a presentation of the page can begin. */
const { screen } = defineProps<{ screen: SceneNode }>()
const store = useEditorStore()
const m = usePrototypeMessages()

/** Text being typed; it reaches the document on change, so typing is one undo step. */
type Typed = Partial<Pick<PrototypeStartingPoint, 'name' | 'description'>>
const typed = ref<Typed>({})

function setStartingPoint(prototypeStartingPoint: PrototypeStartingPoint | null, label: string) {
  store.updateNodeWithUndo(screen.id, { prototypeStartingPoint }, label)
}

/** Starts a flow after the page's others, named by its number. */
function add() {
  const flows = flowStartingPoints(store.graph, screen.parentId ?? store.state.currentPageId)
  const after = flows.at(-1)?.startingPoint.position ?? null
  const name = m.value.flowName({ count: String(flows.length + 1) })
  setStartingPoint(
    { name, description: '', position: orderKeyBetween(after, null) },
    'Add starting point'
  )
}

function commit() {
  const changes = typed.value
  typed.value = {}
  const point = screen.prototypeStartingPoint
  if (point && Object.keys(changes).length > 0)
    setStartingPoint({ ...point, ...changes }, 'Edit starting point')
}
</script>

<template>
  <PanelSection :label="m.flowStartingPoint" :empty="!screen.prototypeStartingPoint">
    <template #actions>
      <IconButton
        v-if="screen.prototypeStartingPoint"
        :label="m.removeStartingPoint"
        @click="setStartingPoint(null, 'Remove starting point')"
      >
        <icon-hugeicons-minus class="size-3.5" />
      </IconButton>
      <IconButton
        v-else
        :label="m.addStartingPoint"
        data-test-id="prototype-add-starting-point"
        @click="add"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>
    <template v-if="screen.prototypeStartingPoint">
      <AppInput
        size="sm"
        data-property="prototype-flow-name"
        :aria-label="m.name"
        :model-value="typed.name ?? screen.prototypeStartingPoint.name"
        @update:model-value="typed.name = String($event)"
        @change="commit"
      />
      <AppInput
        size="sm"
        class="mt-1"
        :aria-label="m.description"
        :placeholder="m.description"
        :model-value="typed.description ?? screen.prototypeStartingPoint.description"
        @update:model-value="typed.description = String($event)"
        @change="commit"
      />
    </template>
  </PanelSection>
</template>
