<script setup lang="ts">
import { compact } from 'es-toolkit/array'
import { computed, ref } from 'vue'

import type { ModelLine } from '@/components/chat/models/lines'
import ModelMenu from '@/components/chat/models/ModelMenu.vue'
import ProviderLogo from '@/components/settings/provider/ProviderLogo.vue'
import { slotClasses } from '@/components/ui/styles'
import { modelPickerTheme } from '@/theme/settings/models'

/** A field that opens the chat's menu of models. Attributes go to the field. */
defineOptions({ inheritAttrs: false })
const { chosen, detail, label, lines, name } = defineProps<{
  /** What the field is for; people who cannot see it hear the model in use after it. */
  label: string
  lines: ModelLine[]
  /** The key of the line in use. */
  chosen?: string
  /** What the field says, where the line's own name is not enough. */
  name?: string
  /** Shown after the name, such as how hard the model thinks. */
  detail?: string
}>()
const emit = defineEmits<{ choose: [key: string] }>()
/** What else the chosen model can be set to; the menu then stays open once one is picked. */
const slots = defineSlots<{ beside?(): unknown }>()

const classes = slotClasses(modelPickerTheme())
const open = ref(false)
const inUse = computed(() => lines.find(({ key }) => key === chosen))
const shown = computed(() => name ?? inUse.value?.name)
const spoken = computed(() => compact([label, shown.value, detail]).join(', '))

function choose(key: string) {
  emit('choose', key)
  if (!slots.beside) open.value = false
}
</script>

<template>
  <ModelMenu
    v-model:open="open"
    side="bottom"
    align="end"
    data-test-id="settings-model-menu"
    :label="label"
    :lines="lines"
    :chosen="chosen"
    @choose="choose"
  >
    <template #trigger>
      <button type="button" v-bind="$attrs" :aria-label="spoken" :class="classes.trigger">
        <ProviderLogo v-if="inUse?.provider" :provider="inUse.provider" :class="classes.logo" />
        <span :class="classes.name">{{ shown }}</span>
        <span v-if="detail" :class="classes.detail">{{ detail }}</span>
        <icon-hugeicons-chevron-down :class="classes.arrow" />
      </button>
    </template>
    <template v-if="$slots.beside" #beside><slot name="beside" /></template>
  </ModelMenu>
</template>
