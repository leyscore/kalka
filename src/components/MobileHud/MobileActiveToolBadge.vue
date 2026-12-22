<script setup lang="ts">
import { computed } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import { toolIcons } from '@/app/editor/icons/tools'
import { feedbackTransition } from '@/theme/motion/styles'

const store = useEditorStore()
const tool = computed(() => store.state.activeTool)
</script>

<template>
  <div
    class="flex size-8 items-center justify-center rounded-full border border-glass-strong-border bg-glass-strong shadow-(--toolbar-shadow) backdrop-blur-[28px] transition-colors duration-150"
  >
    <Transition mode="out-in" v-bind="feedbackTransition">
      <component :is="toolIcons[tool]" :key="tool" class="size-3.5 text-primary" />
    </Transition>
  </div>
</template>
