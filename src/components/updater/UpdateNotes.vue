<script setup lang="ts">
import { useId } from 'vue'

import { useI18n } from '@kalka/vue'

import { openExternalLink } from '@/app/shell/ui'
import type { ReleaseInfo } from '@/app/shell/updater/session'
import ExternalLink from '@/components/links/ExternalLink.vue'
import { MarkdownContent } from '@/components/markdown/lazy'
import { slotClasses } from '@/components/ui/styles'
import { releaseNotesURL } from '@/constants'
import { updatePromptTheme } from '@/theme/updater'

/** What a release changes, with a way to read it in full on the web. */
const { release } = defineProps<{ release: ReleaseInfo }>()

const { updates: messages } = useI18n()
const headingId = useId()
const classes = slotClasses(updatePromptTheme())

/** This window shows nothing but the prompt, so a link in the notes opens in the browser. */
function follow(event: MouseEvent) {
  const link = event.target instanceof Element ? event.target.closest('a') : null
  if (!link?.href) return
  event.preventDefault()
  event.stopPropagation()
  void openExternalLink(link.href)
}
</script>

<template>
  <div :class="classes.notesHeader">
    <h2 :id="headingId" :class="classes.notesLabel">{{ messages.whatsNew }}</h2>
    <ExternalLink :href="releaseNotesURL(release.version)" class="text-2xs">
      {{ messages.fullReleaseNotes }}
    </ExternalLink>
  </div>
  <!-- Focusable, so the arrow keys scroll notes that are longer than the window. -->
  <div
    data-slot="update-notes"
    role="region"
    tabindex="0"
    :aria-labelledby="headingId"
    :class="classes.notes"
    @click.capture="follow"
  >
    <MarkdownContent v-if="release.notes" :content="release.notes" density="comfortable" />
    <p v-else :class="classes.empty">{{ messages.noNotes }}</p>
  </div>
</template>
