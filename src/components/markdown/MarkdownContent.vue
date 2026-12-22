<script setup lang="ts">
import { computed } from 'vue'
import { Markdown } from 'vue-stream-markdown'

import { IS_BROWSER } from '@kalka/core/constants'

import { createMarkdownHardenOptions, markdownExtensions } from '@/app/shell/markdown/config'
import { animationsEnabled } from '@/app/shell/motion'
import { resolvedAppTheme } from '@/app/shell/theme'
import InlineCode from '@/components/markdown/InlineCode.vue'
import MarkdownTooltip from '@/components/markdown/MarkdownTooltip.vue'
import TaskCheckbox from '@/components/markdown/TaskCheckbox.vue'
import { useSlotClasses } from '@/components/ui/styles'
import { markdownTheme, type MarkdownDensity } from '@/theme/markdown'

/** Markdown from outside the app, such as a reply or release notes, in the app's own style. */
const {
  content,
  mode = 'static',
  density = 'compact',
  highlightCode = false,
  class: className
} = defineProps<{
  content: string
  /** `streaming` reads text that is still being written, unclosed marks included. */
  mode?: 'static' | 'streaming'
  density?: MarkdownDensity
  /** Colors fenced code, for which the highlighter is loaded; leave it off where code is rare. */
  highlightCode?: boolean
  class?: string
}>()

/** How the renderer is set up everywhere: what it draws itself, and what the app draws for it. */
const SETUP = {
  components: { code: InlineCode, input: TaskCheckbox },
  uiComponents: { Tooltip: MarkdownTooltip },
  hardenOptions: createMarkdownHardenOptions(
    IS_BROWSER ? window.location.origin : 'http://localhost/'
  ),
  // A favicon beside each link would be a request to every site a reply mentions.
  linkOptions: { favicon: false },
  previewers: false,
  // A table can be copied; pictures open in the app's viewer, and code has no room for more.
  controls: {
    image: false,
    code: { download: false, fullscreen: false },
    table: { copy: true, download: false, fullscreen: false }
  }
} as const

const dark = computed(() => resolvedAppTheme.value === 'dark')
const classes = useSlotClasses(
  () => markdownTheme(),
  () => undefined,
  () => ({ slot: 'root', class: className })
)
</script>

<template>
  <div data-slot="markdown" :class="classes.root">
    <Markdown
      v-bind="SETUP"
      :content
      :mode
      :extensions="highlightCode ? markdownExtensions : undefined"
      :is-dark="dark"
      :enable-animate="animationsEnabled"
      :data-markdown-mode="mode"
      :data-markdown-density="density"
      :class="classes.markdown"
    />
  </div>
</template>
