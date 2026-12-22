<script setup lang="ts">
import { useEditorStore } from '@/app/editor/active-store'
import { feedbackTransition } from '@/theme/motion/styles'

const store = useEditorStore()
</script>

<template>
  <Transition v-bind="feedbackTransition">
    <p
      v-if="store.state.actionToast"
      :key="store.state.actionToast"
      class="flex h-8 items-center rounded-full border border-glass-strong-border bg-glass-strong px-3 text-xs whitespace-nowrap text-primary shadow-(--toolbar-shadow) backdrop-blur-[28px]"
    >
      {{ store.state.actionToast }}
    </p>
  </Transition>
</template>
