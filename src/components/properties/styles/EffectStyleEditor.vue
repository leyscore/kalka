<script setup lang="ts">
import type { Effect, SceneNode } from '@kalka/scene-graph'
import { useEffectsControls, useI18n } from '@kalka/vue'

import { useStyleEdit } from '@/app/editor/styles/edit'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

import EffectSettings from './EffectSettings.vue'
import StyleNameField from './StyleNameField.vue'
import StyleValueRow from './StyleValueRow.vue'
import StyleValueSection from './StyleValueSection.vue'

/**
 * An effect style's name and effects, as Figma's Edit effect style shows them. A change is made
 * to the style and every layer using it in one undo step; a drag shows each value live.
 */
const { definition } = defineProps<{ definition: SceneNode }>()
const { panels } = useI18n()
const controls = useEffectsControls()
const { expandedIndex: expanded } = controls
const edit = useStyleEdit(() => definition)

const changed = (index: number, changes: Partial<Effect>) => ({
  effects: definition.effects.map((effect, at) =>
    at === index ? { ...effect, ...changes } : effect
  )
})
const change = (index: number, changes: Partial<Effect>) => edit.commit(changed(index, changes))

function add() {
  edit.commit({ effects: [...definition.effects, controls.createDefaultEffect()] })
}

function remove(index: number) {
  controls.adjustExpandedAfterRemove(index)
  edit.commit({ effects: definition.effects.toSpliced(index, 1) })
}
</script>

<template>
  <div class="flex flex-col gap-3" data-test-id="effect-style-editor">
    <StyleNameField :definition="definition" />
    <StyleValueSection
      :label="panels.effects"
      :add-label="panels.addEffect"
      data-test-id="effect-style-add-effect"
      @add="add"
    >
      <div v-for="(effect, index) in definition.effects" :key="index" data-effect-group>
        <StyleValueRow
          :visible="effect.visible"
          :remove-label="panels.removeEffect"
          @toggle="change(index, { visible: !effect.visible })"
          @remove="remove(index)"
        >
          <div class="flex min-w-0 flex-1 items-center gap-1.5">
            <IconButton
              :label="
                expanded === index ? panels.collapseEffectSettings : panels.expandEffectSettings
              "
              :active="expanded === index"
              :aria-expanded="expanded === index"
              data-property="effect-expand"
              @click="controls.toggleExpand(index)"
            >
              <icon-hugeicons-blend class="size-3.5" />
            </IconButton>
            <AppSelect
              class="min-w-0 flex-1"
              :model-value="effect.type"
              :options="controls.effectOptions"
              :label="panels.effects"
              data-property="effect-type"
              @update:model-value="controls.updateType(change, definition, index, $event)"
            />
          </div>
        </StyleValueRow>
        <EffectSettings
          v-if="expanded === index"
          :effect="effect"
          :shadow="controls.isShadow(effect.type)"
          @scrub="edit.preview(changed(index, $event))"
          @change="change(index, $event)"
        />
      </div>
    </StyleValueSection>
  </div>
</template>
