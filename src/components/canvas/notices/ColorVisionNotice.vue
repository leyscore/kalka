<script setup lang="ts">
import { computed } from 'vue'

import type { ColorVision } from '@kalka/core/canvas'
import { useI18n, useLaunchMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { COLOR_VISIONS } from '@/app/editor/canvas/color-vision'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { canvasNotice } from '@/theme/notice-bar'

/** Says that the canvas shows its colors as someone color-blind sees them, and which way. */
const store = useEditorStore()
const { menu } = useI18n()
const launch = useLaunchMessages()
const ui = canvasNotice()

const vision = computed(() => store.state.colorVision ?? null)
const options = computed(() => COLOR_VISIONS.map((value) => ({ value, label: menu.value[value] })))

function show(next: ColorVision | null) {
  store.state.colorVision = next
}
</script>

<template>
  <div v-if="vision" role="status" :class="ui.bar()" data-test-id="color-vision">
    <icon-hugeicons-eye :class="ui.icon()" aria-hidden="true" />
    <AppSelect
      :label="menu.colorVision"
      :options="options"
      :model-value="vision"
      :ui="{ trigger: 'w-auto bg-transparent' }"
      @update:model-value="show"
    />
    <IconButton :label="launch.allColors" @click="show(null)">
      <icon-hugeicons-cancel-01 class="size-3.5" />
    </IconButton>
  </div>
</template>
