<script setup lang="ts">
import { computed } from 'vue'

import { useCommonMessages, useLaunchMessages } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import { endPick, launchDialog } from '@/app/editor/launch/dialog'
import AppButton from '@/components/ui/button/AppButton.vue'
import { canvasNotice } from '@/theme/notice-bar'

/** Asks for the layer that Prepare for launch waits for: any one, selected as always. */
const store = useEditorStore()
const messages = useLaunchMessages()
const common = useCommonMessages()
const ui = canvasNotice()

const pick = computed(() => {
  const { value } = launchDialog.picking
  return value?.store === store ? value : null
})
const layerId = computed(() => {
  const [id, ...others] = store.state.selectedIds
  return others.length === 0 ? id : undefined
})
const words = computed(() =>
  pick.value?.use === 'share'
    ? messages.value.pickShareImage({ page: pick.value.page })
    : messages.value.pickIcon
)
</script>

<template>
  <div v-if="pick" role="status" :class="ui.bar()" data-test-id="pick-layer">
    <icon-hugeicons-cursor-02 :class="ui.icon()" aria-hidden="true" />
    <span :class="ui.words()">{{ words }}</span>
    <AppButton size="xs" variant="ghost" @click="endPick()">{{ common.cancel }}</AppButton>
    <AppButton
      size="xs"
      color="primary"
      variant="solid"
      :disabled="!layerId"
      data-test-id="pick-layer-use"
      @click="endPick(layerId)"
    >
      {{ messages.useLayer }}
    </AppButton>
  </div>
</template>
