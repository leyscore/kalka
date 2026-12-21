<script setup lang="ts">
import { useI18n, useLayoutControlsContext } from '@kalka/vue'

const ctx = useLayoutControlsContext()
const { panels } = useI18n()

function toggle() {
  const { clipsContent, id } = ctx.node
  ctx.editor.updateNodeWithUndo(id, { clipsContent: !clipsContent }, 'Toggle clip content')
}
</script>

<template>
  <label class="mt-2 flex cursor-pointer items-center gap-2 text-xs text-surface">
    <input
      type="checkbox"
      class="accent-accent"
      data-test-id="clip-content-checkbox"
      :checked="ctx.node.clipsContent"
      @change="toggle"
    />
    {{ panels.clipContent }}
  </label>
</template>
