<script setup lang="ts">
import { useWindowSize } from '@vueuse/core'
import { motion } from 'motion-v'
import { DialogDescription, DialogTitle } from 'reka-ui'
import { computed, ref } from 'vue'

import { useI18n } from '@kalka/vue'

import { animationsEnabled } from '@/app/shell/motion'
import { resolvedAppTheme } from '@/app/shell/theme'
import BrandMark from '@/components/brand/BrandMark.vue'
import { welcomeReady } from '@/theme/onboarding'

/**
 * The welcome's last screen: two lines run from the top corners to the bottom middle, the sides
 * they cut off take the panels' tone, and light travels slowly along them. The mark, the
 * greeting and one way in sit in the dark wedge between. Starting opens the two sides wide and
 * fades onto the app.
 */
const {
  name,
  downloading = false,
  agent = null,
  library = null
} = defineProps<{
  name: string
  downloading?: boolean
  /** The agent the person connected, and the library it looks in for references. */
  agent?: string | null
  library?: string | null
}>()
const emit = defineEmits<{ opening: []; start: [] }>()

const { welcome } = useI18n()
const ui = welcomeReady()
const { width, height } = useWindowSize()

/** What was just set up, so the person knows who draws and where it looks. */
const summary = computed(() => {
  const say = welcome.value
  if (downloading) return say.readyIntroDownloading
  if (agent && library) return say.readyWithBoth({ agent, library })
  if (agent) return say.readyWithAgent({ agent })
  return library ? say.readyWithLibrary({ library }) : null
})

/** Each line's length and slope, from a top corner to the bottom middle of the window. */
const line = computed(() => ({
  length: Math.hypot(width.value / 2, height.value),
  angle: (Math.atan2(height.value, width.value / 2) * 180) / Math.PI
}))

const opening = ref(false)
const OPEN_SECONDS = 0.9
function start(): void {
  if (opening.value) return
  if (!animationsEnabled.value) {
    emit('start')
    return
  }
  opening.value = true
  emit('opening')
  setTimeout(() => emit('start'), OPEN_SECONDS * 1000)
}

const ease = [0.65, 0, 0.35, 1] as const
const draw = { duration: animationsEnabled.value ? 0.8 : 0, ease }
const open = { duration: OPEN_SECONDS, ease }
/** How far each side slides out as the screen opens onto the app. */
const away = computed(() => width.value * 0.6)
/** The light along each line: a slow pass, again and again. */
const light = { duration: 7, ease: 'linear', repeat: Infinity } as const
</script>

<template>
  <motion.div
    :class="ui.root()"
    :initial="animationsEnabled ? { clipPath: 'inset(0 0 0 66.6%)' } : false"
    :animate="{ clipPath: 'inset(0 0 0 0%)', opacity: opening ? 0 : 1 }"
    :transition="opening ? { ...open, delay: 0.25 } : { duration: 0.75, ease }"
  >
    <motion.div
      :class="ui.side()"
      data-side="left"
      :initial="{ opacity: 0 }"
      :animate="{ opacity: 1, x: opening ? -away : 0 }"
      :transition="opening ? open : { ...draw, delay: 0.9 }"
    />
    <motion.div
      :class="ui.side()"
      data-side="right"
      :initial="{ opacity: 0 }"
      :animate="{ opacity: 1, x: opening ? away : 0 }"
      :transition="opening ? open : { ...draw, delay: 0.9 }"
    />

    <motion.span
      v-for="side in ['left', 'right'] as const"
      :key="side"
      :class="ui.line()"
      :data-side="side"
      :style="{
        width: `${line.length}px`,
        rotate: `${side === 'left' ? line.angle : -line.angle}deg`
      }"
      :initial="{ scaleX: 0 }"
      :animate="{ scaleX: 1, x: opening ? (side === 'left' ? -away : away) : 0 }"
      :transition="opening ? open : { ...draw, delay: 0.5 }"
    >
      <motion.span
        :class="ui.light()"
        :initial="{ backgroundPositionX: side === 'left' ? '-40%' : '140%' }"
        :animate="{ backgroundPositionX: side === 'left' ? '140%' : '-40%' }"
        :transition="animationsEnabled ? { ...light, delay: 1.4 } : { duration: 0 }"
      />
    </motion.span>

    <motion.div
      :class="ui.content()"
      :initial="{ opacity: 0, y: 8 }"
      :animate="opening ? { opacity: 0, y: -8 } : { opacity: 1, y: 0 }"
      :transition="opening ? { duration: 0.35 } : { duration: 0.6, delay: 0.45, ease }"
    >
      <BrandMark variant="app-icon" :appearance="resolvedAppTheme" decorative :class="ui.mark()" />
      <DialogTitle tabindex="-1" :class="ui.title()">
        {{ name ? welcome.readyTitleNamed({ name }) : welcome.readyTitle }}
      </DialogTitle>
      <DialogDescription v-if="summary" :class="ui.text()">{{ summary }}</DialogDescription>
      <button type="button" :class="ui.start()" data-test-id="welcome-finish" @click="start">
        {{ welcome.startDesigning }}
      </button>
    </motion.div>
  </motion.div>
</template>
