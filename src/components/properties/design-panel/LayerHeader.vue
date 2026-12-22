<script setup lang="ts">
import { computed } from 'vue'

import type { SceneNode } from '@kalka/scene-graph'

import type { OptionalSection } from '@/app/editor/design-panel/optional'
import type { LayerTraits } from '@/app/editor/design-panel/subject'
import { sceneLayerIcon } from '@/app/editor/icons/layers'
import PropertyBoundField from '@/components/properties/component-properties/PropertyBoundField.vue'
import { usePropertyBinding } from '@/components/properties/component-properties/usePropertyBinding'
import LayerTypeMenu from '@/components/properties/LayerTypeMenu.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import PanelHeader from '@/components/ui/panel/PanelHeader.vue'
import { designPanel } from '@/theme/panel/design'

import LayerActions from './LayerActions.vue'

const { layer, traits, waiting } = defineProps<{
  layer: SceneNode
  traits: LayerTraits
  waiting: readonly OptionalSection[]
}>()
const emit = defineEmits<{ open: [section: OptionalSection] }>()

const { definition: linkedSwap } = usePropertyBinding('INSTANCE_SWAP')
const icon = computed(() => sceneLayerIcon(layer))
const classes = designPanel()
</script>

<template>
  <PanelHeader :component="traits.main || traits.instance">
    <template #icon>
      <LayerTypeMenu v-if="traits.convertible" :node="layer" :icon="icon" />
      <Tip v-else :label="layer.type">
        <span class="contents" role="img" :aria-label="layer.type">
          <component :is="icon" :class="classes.glyph()" />
        </span>
      </Tip>
    </template>
    <span class="min-w-0" role="heading" aria-level="2">
      <!-- An instance that a property swaps goes by the property, as in Figma. -->
      <PropertyBoundField v-if="linkedSwap" field="INSTANCE_SWAP" compact />
      <template v-else>{{ layer.name }}</template>
    </span>
    <template #actions
      ><LayerActions
        :layer="layer"
        :traits="traits"
        :waiting="waiting"
        @open="emit('open', $event)"
    /></template>
  </PanelHeader>
</template>
