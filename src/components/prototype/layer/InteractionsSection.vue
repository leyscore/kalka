<script setup lang="ts">
import { createPrototypeReaction, type PrototypeReaction, type SceneNode } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { provideActionTargets } from '@/components/prototype/action/targets'
import InteractionRow from '@/components/prototype/InteractionRow.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'
import { prototypePanel } from '@/theme/prototype/panel'

/** What the layer does: its interactions, each a trigger and the actions it runs. */
const { layer } = defineProps<{ layer: SceneNode }>()
const store = useEditorStore()
const m = usePrototypeMessages()
const { note } = prototypePanel()
provideActionTargets(() => layer)

const save = (reactions: PrototypeReaction[]) => store.setReactions(layer.id, reactions)
</script>

<template>
  <PanelSection :label="m.interactions" :empty="layer.reactions.length === 0">
    <template #actions>
      <IconButton
        :label="m.addInteraction"
        data-test-id="prototype-add-interaction"
        @click="save([...layer.reactions, createPrototypeReaction()])"
      >
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </template>
    <p v-if="layer.reactions.length === 0" :class="note()">{{ m.noInteractions }}</p>
    <InteractionRow
      v-for="(reaction, index) in layer.reactions"
      :key="index"
      :reaction="reaction"
      @update="save(layer.reactions.with(index, $event))"
      @remove="save(layer.reactions.toSpliced(index, 1))"
    />
  </PanelSection>
</template>
