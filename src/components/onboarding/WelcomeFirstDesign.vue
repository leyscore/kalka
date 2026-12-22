<script setup lang="ts">
import { nextTick, ref, useTemplateRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { isConfigured } from '@/app/ai/chat/storage'
import { parseDocumentURL, startFromURL, startWithPrompt } from '@/app/home/start'
import { connectAgentFromWelcome } from '@/app/onboarding/welcome'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import { welcomeScreen } from '@/theme/onboarding'

/**
 * The welcome's last answer is the first design: written or said in the chat's own field, from an
 * idea to complete, or from the link of a site. Sending leaves the welcome for the new document.
 */
const emit = defineEmits<{ start: [] }>()

const { welcome } = useI18n()
const ui = welcomeScreen()
const field = useTemplateRef('field')
/** A new field takes the place of the last one when an idea replaces another. */
const turn = ref(0)
const idea = ref('')
const fromSite = ref(false)

async function suggest(words: string): Promise<void> {
  fromSite.value = words === ''
  const typed = field.value?.draft().trim() ?? ''
  // An idea gives way to another; the person's own words stay, and the idea follows them.
  if (typed === idea.value.trim()) {
    turn.value++
    await nextTick()
  }
  idea.value = words
  if (words) field.value?.insert(words)
  field.value?.focus()
}

function send(request: string): void {
  const link = parseDocumentURL(request)
  if (link) {
    emit('start')
    void startFromURL(link)
  } else if (isConfigured.value) {
    emit('start')
    startWithPrompt(request)
  } else {
    connectAgentFromWelcome()
    // The field empties itself once it has sent; what was typed comes back after that.
    void nextTick(() => field.value?.restoreDraft(request))
  }
}
</script>

<template>
  <div :class="ui.chips()">
    <button type="button" :class="ui.chip()" @click="suggest(welcome.ideaPagePrompt)">
      {{ welcome.ideaPage }}
    </button>
    <button type="button" :class="ui.chip()" @click="suggest(welcome.ideaScreenPrompt)">
      {{ welcome.ideaScreen }}
    </button>
    <button type="button" :class="ui.chip()" data-test-id="welcome-site" @click="suggest('')">
      {{ welcome.ideaSite }}
    </button>
  </div>
  <div :class="ui.composer()" data-slot="home-prompt">
    <ChatComposer
      :key="turn"
      ref="field"
      status="ready"
      :label="welcome.promptLabel"
      :placeholder="fromSite ? welcome.ideaSitePlaceholder : welcome.ideaPlaceholder"
      @submit="send"
    />
  </div>
</template>
