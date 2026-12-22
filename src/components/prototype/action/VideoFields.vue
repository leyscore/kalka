<script setup lang="ts">
import { computed } from 'vue'

import type { PrototypeMediaAction } from '@kalka/scene-graph'
import { usePrototypeMessages } from '@kalka/vue'

import NumberField from '@/components/inputs/NumberField.vue'
import { mediaOptions } from '@/components/prototype/options'
import PanelItemRow from '@/components/ui/panel/PanelItemRow.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { prototypePanel } from '@/theme/prototype/panel'

import { useActionTargets } from './targets'

/** Video: the layer that plays it, what happens to it, and for a jump, how far or where to. */
const { action } = defineProps<{ action: PrototypeMediaAction }>()
const emit = defineEmits<{ update: [action: PrototypeMediaAction] }>()
const m = usePrototypeMessages()
const theme = prototypePanel()
const { videos } = useActionTargets()

/** Stands for the interaction's own layer in the list, whose entries cannot be empty. */
const THIS_LAYER = 'this-layer'
const layers = computed(() => [{ value: THIS_LAYER, label: m.value.thisLayer }, ...videos.value])

/** The number a jump takes, or none for the other actions. */
const jump = computed(() => {
  if (action.mediaAction === 'SKIP_TO') return 'newTimestamp'
  return action.mediaAction.startsWith('SKIP_') ? 'amountToSkip' : null
})
</script>

<template>
  <AppSelect
    data-property="prototype-video"
    :label="m.destination"
    :options="layers"
    :model-value="action.destinationId ?? THIS_LAYER"
    @update:model-value="
      emit('update', { ...action, destinationId: $event === THIS_LAYER ? null : $event })
    "
  />
  <PanelItemRow>
    <AppSelect
      data-property="prototype-media-action"
      :label="m.mediaAction"
      :options="mediaOptions(m)"
      :ui="{ trigger: theme.shared() }"
      :model-value="action.mediaAction"
      @update:model-value="emit('update', { ...action, mediaAction: $event })"
    />
    <div v-if="jump" :class="theme.number()" data-property="prototype-media-time">
      <NumberField
        suffix="s"
        :aria-label="m.seconds"
        :min="0"
        :step="1"
        :model-value="action[jump]"
        @commit="
          (seconds: number) => jump && emit('update', { ...action, [jump]: Math.max(0, seconds) })
        "
      />
    </div>
  </PanelItemRow>
</template>
