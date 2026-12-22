<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import AppButton from '@/components/ui/button/AppButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import SwitchRow from './SwitchRow.vue'

/** Whether a dialog or a `<details>` of a page kept as it was written starts open. */
const editor = useEditorStore()
const { panels } = useI18n()

const selected = useSceneComputed(() => {
  const [id, ...others] = editor.state.selectedIds
  const disclosure = id === undefined || others.length > 0 ? null : editor.pageDisclosure(id)
  // A page has no way to start with a popover open.
  if (!disclosure || disclosure.kind === 'popover') return null
  const { isOpen, owner, kind } = disclosure
  // What a closed one holds can't be clicked before something in it is selected.
  const hidesContent = kind === 'details' && !isOpen && editor.graph.getNode(id)?.visible !== false
  return { layer: owner.id, isDialog: kind === 'dialog', isOpen, hidesContent }
})
const label = computed(() =>
  selected.value?.isDialog ? panels.value.pageDialog : panels.value.pageDetails
)

function setOpen(isOpen: boolean) {
  if (selected.value) void editor.setPageDisclosure(selected.value.layer, isOpen)
}
</script>

<template>
  <PanelSection v-if="selected" :label="label" data-test-id="disclosure-section">
    <div class="flex flex-col gap-2">
      <SwitchRow
        data-property="disclosure-open"
        :label="panels.pageStartsOpen"
        :on="selected.isOpen"
        @change="setOpen"
      />
      <AppButton
        v-if="selected.hidesContent"
        data-test-id="disclosure-show"
        variant="outline"
        @click="editor.selectDisclosed(selected.layer)"
      >
        {{ panels.pageShowContent }}
      </AppButton>
    </div>
  </PanelSection>
</template>
