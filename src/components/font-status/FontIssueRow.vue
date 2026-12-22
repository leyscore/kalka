<script lang="ts">
/** The font picked to stand in for a missing one, before it is applied. */
export interface FontReplacement {
  family: string
  weight: number
}
</script>

<script setup lang="ts">
import { computed } from 'vue'

import type { DocumentFontFaceStatus } from '@kalka/core/text'
import { FONT_WEIGHT_NAMES, styleToWeight } from '@kalka/scene-graph'
import { useI18n } from '@kalka/vue'

import FontPicker from '@/components/font-picker/FontPicker.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'

/** A font the document cannot show as drawn: what stands in for it, where, and a way to swap it. */
const { action, issue } = defineProps<{
  issue: DocumentFontFaceStatus
  /** The look of the notice's text buttons. */
  action: string
}>()
const emit = defineEmits<{ replace: [by: FontReplacement] }>()
/** A replacement under way: a family, and the face's own weight until another is chosen. */
const picked = defineModel<FontReplacement>('picked')

const { fonts } = useI18n()
const face = computed(() => `${issue.family} ${issue.style}`)
const layers = computed(() => {
  const count = issue.nodeIds.length
  return count === 1 ? fonts.value.affectedLayer : fonts.value.affectedLayerCount({ count })
})

const weights = Object.entries(FONT_WEIGHT_NAMES).map(([weight, name]) => ({
  value: Number(weight),
  label: name
}))
const nameOf = (weight: number) => FONT_WEIGHT_NAMES[weight] ?? ''
</script>

<template>
  <li data-test-id="font-status-issue" class="flex min-w-0 items-center gap-2">
    <span class="min-w-0 flex-1 truncate">
      <strong>{{ face }}</strong>
      {{ issue.substituteFamily ? `→ ${issue.substituteFamily}` : `— ${fonts.noSubstitute}` }}
      <Tip v-if="issue.reason === 'unsupported-format'" :label="fonts.unsupportedFormat">
        <span class="ms-1 opacity-75">· {{ fonts.unsupportedFormatShort }}</span>
      </Tip>
    </span>
    <span class="shrink-0 text-[10px] opacity-75">{{ layers }}</span>

    <template v-if="picked">
      <AppSelect
        class="max-w-40"
        :label="fonts.replacementStyle({ family: picked.family })"
        :display-label="`${picked.family} ${nameOf(picked.weight)}`"
        :options="weights"
        :model-value="picked.weight"
        @update:model-value="picked = { family: picked.family, weight: $event }"
      />
      <button type="button" :class="action" @click="emit('replace', picked)">
        {{ fonts.replaceApply }}
      </button>
    </template>
    <!-- A family the computer lacks, or only one of its styles: either can be replaced. -->
    <FontPicker
      v-else
      :label="fonts.replaceFontWith({ family: face })"
      :model-value="issue.family"
      @select="(family) => (picked = { family, weight: styleToWeight(issue.style) })"
    >
      <template #trigger="{ label }">
        <button type="button" :aria-label="label" :class="action">{{ fonts.replaceFont }}</button>
      </template>
    </FontPicker>
  </li>
</template>
