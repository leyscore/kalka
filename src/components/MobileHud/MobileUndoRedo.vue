<script setup lang="ts">
import { useEditorCommands, useI18n } from '@kalka/vue'

import HudButton from '@/components/mobile-hud/HudButton.vue'

const { commands: labels } = useI18n()
const { commands } = useEditorCommands()
</script>

<template>
  <div class="flex gap-1.5">
    <HudButton icon-only :label="labels.undo" @click="commands['edit.undo'].run()">
      <icon-hugeicons-undo-02 class="size-3.5" />
    </HudButton>
    <HudButton icon-only :label="labels.redo" @click="commands['edit.redo'].run()">
      <icon-hugeicons-redo-02 class="size-3.5" />
    </HudButton>
  </div>
</template>
