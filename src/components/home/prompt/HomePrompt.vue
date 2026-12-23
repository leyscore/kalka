<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'

import { useAIMessages, useI18n, useVersionsMessages } from '@kalka/vue'

import { isConfigured } from '@/app/ai/chat/storage'
import { openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import { versionCount } from '@/app/ai/versions/requests'
import { useInstructionCatalog } from '@/app/document/instructions/catalog'
import { useEditorStore } from '@/app/editor/active-store'
import {
  parseDocumentURL,
  startFromURL,
  startSystemFromURL,
  startWithPrompt
} from '@/app/home/start'
import {
  referenceLibrariesDismissed,
  useReferenceLibraries
} from '@/app/integrations/mcp/libraries'
import { openSettings } from '@/app/settings/open'
import { toast } from '@/app/shell/ui'
import { activeTab } from '@/app/tabs'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import ChatProfileSelect from '@/components/chat/ChatProfileSelect.vue'
import ImageDraftList from '@/components/chat/input/ImageDraftList.vue'
import { useImageDrafts } from '@/components/chat/input/useImageDrafts'
import { useImageDrop } from '@/components/chat/input/useImageDrop'
import { useLeadAgent } from '@/components/chat/input/useLeadAgent'
import ChatOptions from '@/components/chat/rights/ChatOptions.vue'
import { useHomeFocus } from '@/components/home/useHomeFocus'
import AttachMenu from '@/components/references/AttachMenu.vue'
import LibraryReminder from '@/components/references/LibraryReminder.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppDropOverlay from '@/components/ui/feedback/AppDropOverlay.vue'
import { homePrompt } from '@/theme/home/start'

import HomeLinkChoices from './HomeLinkChoices.vue'

/**
 * Asks the AI agent for a design, in the chat's own field: sending opens a new document with the
 * request, its images and the versions asked for in the chat. A link alone offers what to do with
 * it. Without a model, connecting one takes the model's place, and a request sent anyway stays
 * here while AI setup opens.
 */
interface PromptField {
  focus: () => void
  draft: () => string
  insert: (words: string) => void
  restoreDraft: (text: string) => boolean
}

const { welcome } = useI18n()
const ai = useAIMessages()
const versionTexts = useVersionsMessages()
const store = useEditorStore()
const styles = homePrompt()
const agent = useLeadAgent(store)
const instructions = useInstructionCatalog(() => store)

const root = useTemplateRef<HTMLElement>('root')
const field = useTemplateRef<PromptField>('field')
const drafts = useImageDrafts((message) => void toast.error(message))
const { full, images } = drafts
const { dragging } = useImageDrop(root, {
  enabled: () => !full.value,
  onImages: (files) => void drafts.add(files)
})

useHomeFocus(() => field.value?.focus())

/**
 * Home stays behind the open design, but its field does not: the chat has the only composer
 * there. What was typed waits here until Home is back.
 */
const inFront = computed(() => activeTab.value?.kind === 'home')
const kept = ref('')
/** The link being opened, which is used up as soon as its design covers Home. */
let opening: string | null = null
watch(inFront, async (shown) => {
  if (!shown) {
    const draft = field.value?.draft() ?? ''
    kept.value = opening !== null && parseDocumentURL(draft)?.href === opening ? '' : draft
    return
  }
  await nextTick()
  field.value?.restoreDraft(kept.value)
})

/** The link the request is made of, when it is nothing else. */
const link = computed(() => parseDocumentURL(field.value?.draft() ?? ''))

const attaching = ref(false)
const { connected, libraries } = useReferenceLibraries()
/** Until one is connected or the offer is turned down, here or in the chat. */
const remind = computed(
  () => isConfigured.value && !connected.value && !referenceLibrariesDismissed.value
)

/** Several versions show here, since the options that ask for them are folded away. */
const hint = computed(() => {
  if (!isConfigured.value) return welcome.value.promptPlaceholderSetup
  const count = versionCount.value
  return count > 1 ? versionTexts.value.placeholder({ count }) : welcome.value.promptPlaceholder
})

async function openLink(url: URL, as: 'copy' | 'system'): Promise<void> {
  opening = url.href
  try {
    await (as === 'copy' ? startFromURL(url) : startSystemFromURL(url))
    await nextTick()
  } catch (failure) {
    // Home may be left meanwhile; the link waits there to be tried again.
    if (!inFront.value) kept.value ||= url.href
    throw failure
  } finally {
    opening = null
  }
}

function send(request: string, typed = request): void {
  if (!isConfigured.value) {
    openAISetup('connect')
    // The field empties itself once it has sent; what was typed comes back after that.
    void nextTick(() => field.value?.restoreDraft(typed))
    return
  }
  startWithPrompt(request, drafts.take())
}
</script>

<template>
  <div ref="root" data-slot="home-prompt" :class="styles.root()">
    <ChatComposer
      v-if="inFront"
      ref="field"
      status="ready"
      :catalog="instructions.catalog.value"
      :label="welcome.promptLabel"
      :placeholder="hint"
      @paste="drafts.paste"
      @settings="openSettings('dictation')"
      @submit="send($event)"
      @suggest="instructions.refresh"
    >
      <template v-if="images.length" #attachment>
        <ImageDraftList :images="images" @remove="drafts.remove" />
      </template>
      <template #leading>
        <AttachMenu
          v-model:open="attaching"
          :full="full"
          @image="drafts.choose"
          @site="field?.insert($event)"
        />
      </template>
      <template #model>
        <div v-if="isConfigured" :class="styles.model()">
          <ChatProfileSelect v-bind="agent" />
        </div>
        <AppButton v-else data-test-id="home-connect-ai" @click="openAISetup('connect')">
          <template #leading><icon-hugeicons-sparkles :class="styles.connect()" /></template>
          {{ welcome.promptConnect }}
        </AppButton>
      </template>
      <template v-if="isConfigured" #options><ChatOptions versions /></template>
      <template #overlay>
        <AppDropOverlay shape="field" accepts :label="ai.dropImagesToAttach" :visible="dragging" />
      </template>
    </ChatComposer>
    <HomeLinkChoices v-if="link" :url="link" :open="openLink" @inspire="send($event, link.href)" />
    <LibraryReminder
      v-else-if="remind"
      :libraries="libraries"
      @choose="attaching = true"
      @dismiss="referenceLibrariesDismissed = true"
    />
  </div>
</template>
