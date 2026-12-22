<script setup lang="ts">
import type { BlendMode, Effect } from '@kalka/scene-graph'
import { useEffectsControls, useI18n } from '@kalka/vue'

import { useBlendModeOptions } from '@/components/properties/blend-mode/use'
import EffectColor from '@/components/properties/effects/EffectColor.vue'
import EffectKindSettings from '@/components/properties/effects/EffectKindSettings.vue'
import EffectTypeRow from '@/components/properties/effects/EffectTypeRow.vue'
import ShadowFields from '@/components/properties/effects/ShadowFields.vue'
import ListRow from '@/components/properties/item-list/ListRow.vue'
import ListSection from '@/components/properties/item-list/ListSection.vue'
import PanelFieldGroup from '@/components/ui/panel/PanelFieldGroup.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

const { panels } = useI18n()
const controls = useEffectsControls()
const { expandedIndex, isShadow } = controls
const blendModes = useBlendModeOptions()

/** Shadows and one- or two-tone noise draw in a color, which a variable can set. */
function hasColor({ noiseType, type }: Effect): boolean {
  return isShadow(type) || (type === 'NOISE' && noiseType !== 'MULTITONE')
}
</script>

<template>
  <ListSection
    v-slot="{ actions, activeNode, flush, rows }"
    list="effects"
    :create="controls.createDefaultEffect"
  >
    <div
      v-for="(effect, index) in rows"
      :key="`${index}:${effect.visible ? 'visible' : 'hidden'}`"
      data-effect-group
      :data-effect-index="index"
    >
      <ListRow
        class="items-start"
        list="effects"
        :index="index"
        @remove="controls.adjustExpandedAfterRemove(index)"
      >
        <EffectTypeRow
          :effect="effect"
          :expanded="expandedIndex === index"
          :options="controls.effectOptions"
          :shadow="isShadow(effect.type)"
          @toggle="controls.toggleExpand(index)"
          @choose="controls.updateType(actions.patch, activeNode, index, $event)"
        />
      </ListRow>

      <div
        v-if="expandedIndex === index"
        class="flex flex-col gap-1.5 py-2"
        data-slot="effect-settings"
      >
        <PanelFieldGroup :label="panels.blendMode">
          <AppSelect
            data-property="effect-blend-mode"
            :label="panels.blendMode"
            :options="blendModes"
            :model-value="effect.blendMode ?? 'NORMAL'"
            @update:model-value="
              (blendMode: BlendMode) => {
                actions.patch(index, { blendMode })
                flush()
              }
            "
          />
        </PanelFieldGroup>
        <ShadowFields
          v-if="isShadow(effect.type)"
          :effect="effect"
          :index="index"
          :node-id="activeNode?.id ?? ''"
          @scrub="controls.scrubEffect(activeNode, index, $event)"
          @commit="controls.commitEffect(activeNode, index, $event)"
        />
        <EffectKindSettings
          v-else
          :effect="effect"
          :index="index"
          :node-id="activeNode?.id ?? ''"
          @scrub="controls.scrubEffect(activeNode, index, $event)"
          @commit="controls.commitEffect(activeNode, index, $event)"
          @change="
            (changes) => {
              actions.patch(index, changes)
              flush()
            }
          "
        />
        <EffectColor
          v-if="hasColor(effect)"
          :color="effect.color"
          :index="index"
          :node-id="activeNode?.id ?? ''"
          @scrub="controls.scrubEffect(activeNode, index, $event)"
          @commit="controls.commitEffect(activeNode, index, $event)"
          @change="actions.patch(index, $event)"
        />
      </div>
    </div>
  </ListSection>
</template>
