<script setup lang="ts">
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

import AppCheckRow from '@/components/ui/toggle/AppCheckRow.vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

function toggle() {
  const { clipsContent, id } = ctx.node
  ctx.editor.updateNodeWithUndo(id, { clipsContent: !clipsContent }, 'Toggle clip content')
}
</script>

<template>
  <AppCheckRow
    class="mt-1"
    data-test-id="clip-content-checkbox"
    :label="panels.clipContent"
    :model-value="ctx.node.clipsContent"
    @update:model-value="toggle"
  />
</template>
