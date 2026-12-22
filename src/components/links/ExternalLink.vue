<script setup lang="ts">
import { tv } from 'tailwind-variants'

import { openExternalLink } from '@/app/shell/ui'
import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import { IS_TAURI } from '@/constants'
import linkTheme from '@/theme/link'

/** A link that leaves the app, and says so with an arrow. */
const { href, ui } = defineProps<{ href: string; ui?: ThemeUI<typeof linkTheme> }>()
const classes = useSlotClasses(tv(linkTheme), () => ui)

/** Desktop WebViews cannot open external pages themselves, so route them to the system browser. */
function navigate(event: MouseEvent) {
  if (!IS_TAURI) return
  event.preventDefault()
  void openExternalLink(href)
}
</script>

<template>
  <a :href="href" target="_blank" rel="noopener noreferrer" :class="classes.base" @click="navigate">
    <slot />
    <icon-hugeicons-external-link :class="classes.icon" aria-hidden="true" />
  </a>
</template>
