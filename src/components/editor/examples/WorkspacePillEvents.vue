<script setup lang="ts">
import { ref } from 'vue'

import WorkspacePill from '@/components/editor/WorkspacePill.vue'

/** Both pills over a bit of canvas, and the last things pressed on them, newest first. */
const events = ref<string[]>([])
function log(event: string) {
  events.value = [event, ...events.value.slice(0, 3)]
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <div class="relative h-20 w-[520px] rounded-lg bg-canvas">
      <WorkspacePill
        document-name="Settings screen"
        mode="preview"
        shortcut="⌥⌘↩"
        @reset="log('reset')"
        @leave="log('leave')"
      />
    </div>
    <div class="relative h-20 w-[520px] rounded-lg bg-canvas">
      <WorkspacePill
        document-name="Settings screen"
        mode="collapsed"
        shortcut="⌘\"
        @show-ui="log('show UI')"
      />
    </div>
    <ul aria-label="Events" class="text-xs text-muted">
      <li v-for="(event, index) in events" :key="index">{{ event }}</li>
    </ul>
  </div>
</template>
