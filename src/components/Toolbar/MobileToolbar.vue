<script setup lang="ts">
import { AnimatePresence, motion } from 'motion-v'
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'
import { computed } from 'vue'

import type { EditorToolDef } from '@kalka/core/editor'
import { useToolbarState, vTestId } from '@kalka/vue'

import { animationsEnabled } from '@/app/shell/motion'
import { useMotionTransitions } from '@/app/shell/motion/transitions'
import { useActionToast } from '@/app/shell/toast/action'
import { useToolbarActions, type ToolbarAction } from '@/components/Toolbar/actions'
import MobileToolbarPager from '@/components/Toolbar/MobileToolbarPager.vue'
import ToolbarTool from '@/components/Toolbar/ToolbarTool.vue'
import theme from '@/theme/toolbar'

/**
 * The toolbar of a phone: one page at a time of tools, editing and arranging, which slide by as
 * the arrows turn them. The slot follows every page, for commands such as placing an icon.
 */
const { editable } = defineProps<{
  tools: EditorToolDef[]
  /** A document open to view only has nothing to edit or arrange. */
  editable: boolean
}>()

const PAGES = ['tools', 'edit', 'arrange'] as const
const { mobileCategory, slideDirection, hasPrev, hasNext, goPrev, goNext } = useToolbarState()
const page = computed(() => PAGES[mobileCategory.value])

const { edit, arrange } = useToolbarActions()
const actions = computed(() => {
  if (!editable) return []
  return page.value === 'edit' ? edit.value : arrange.value
})

const { showActionToast } = useActionToast()
/** Icons alone say little on a phone, so what an action did shows by name for a moment. */
function run(action: ToolbarAction) {
  action.run()
  showActionToast(action.label)
}

const styles = tv(theme)()
const { quick, layout } = useMotionTransitions()
/** Pages come in from the side turned to and leave by the other. */
const SLIDE = 20
const slide = {
  initial: (direction: unknown) => ({ opacity: 0, x: Number(direction) * SLIDE }),
  animate: { opacity: 1, x: 0 },
  exit: (direction: unknown) => ({ opacity: 0, x: Number(direction) * -SLIDE })
}
</script>

<template>
  <div
    data-test-id="mobile-toolbar"
    data-canvas-obstacle
    class="fixed bottom-[calc(56px+env(safe-area-inset-bottom)+0.75rem)] left-1/2 z-20 flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-1.5"
  >
    <MobileToolbarPager data-test-id="mobile-toolbar-prev" :available="hasPrev" @click="goPrev">
      <icon-hugeicons-chevron-left :class="styles.navigationIcon()" />
    </MobileToolbarPager>

    <ToolbarRoot as-child>
      <motion.div
        data-test-id="mobile-toolbar-container"
        :layout="animationsEnabled"
        :transition="layout"
        class="relative flex h-11 items-center overflow-hidden rounded-xl border border-glass-strong-border bg-glass-strong px-2 shadow-(--toolbar-shadow) backdrop-blur-[28px] backdrop-saturate-150"
      >
        <AnimatePresence mode="popLayout" :custom="slideDirection">
          <motion.div
            :key="page"
            v-test-id="`mobile-toolbar-${page}`"
            class="flex gap-0.5"
            initial="initial"
            animate="animate"
            exit="exit"
            :variants="slide"
            :transition="quick"
          >
            <template v-if="page === 'tools'">
              <ToolbarTool v-for="tool in tools" :key="tool.key" mobile :tool="tool" />
            </template>
            <template v-else>
              <ToolbarButton
                v-for="action in actions"
                :key="action.label"
                v-test-id="`mobile-toolbar-${action.label.toLowerCase()}`"
                :aria-label="action.label"
                :class="styles.action()"
                @click="run(action)"
              >
                <component :is="action.icon" :class="styles.actionIcon()" />
              </ToolbarButton>
            </template>
          </motion.div>
        </AnimatePresence>
        <slot />
      </motion.div>
    </ToolbarRoot>

    <MobileToolbarPager data-test-id="mobile-toolbar-next" :available="hasNext" @click="goNext">
      <icon-hugeicons-chevron-right :class="styles.navigationIcon()" />
    </MobileToolbarPager>
  </div>
</template>
