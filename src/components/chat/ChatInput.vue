<script setup lang="ts">
import type { ChatStatus } from 'ai'
import { computed, nextTick, useTemplateRef, watch } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import { useAIMessages, useSelectionState, useVersionsMessages } from '@kalka/vue'

import { MAX_IMAGE_ATTACHMENTS } from '@/app/ai/attachment/image/types'
import { selectionAskPending, takeSelectionAsk } from '@/app/ai/chat/ask-selection'
import { appendReferencedNodeContext } from '@/app/ai/chat/context'
import type { ChatSubmission } from '@/app/ai/chat/submission/types'
import { useAIChat } from '@/app/ai/chat/use'
import { leadAgentName } from '@/app/ai/tools/run'
import { versionCount } from '@/app/ai/versions/requests'
import { useInstructionCatalog } from '@/app/document/instructions/catalog'
import { useEditorStore } from '@/app/editor/active-store'
import { namedAgentColor } from '@/app/presence/registry'
import { openSettings } from '@/app/settings/open'
import ChatComposer from '@/components/chat/ChatComposer.vue'
import ChatProfileSelect from '@/components/chat/ChatProfileSelect.vue'
import ChatThinkingSelect from '@/components/chat/ChatThinkingSelect.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppDropOverlay from '@/components/ui/feedback/AppDropOverlay.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

import ChatAboutRow from './input/ChatAboutRow.vue'
import ImageDraftList from './input/ImageDraftList.vue'
import { releaseImages, useImageDrafts } from './input/useImageDrafts'
import { useLayerReferences } from './input/useLayerReferences'

/** The composer of the open document: the text, the images and layers it carries, who answers. */
const {
  disabled = false,
  dragging = false,
  placeholder,
  status,
  versions = false
} = defineProps<{
  status: ChatStatus
  disabled?: boolean
  /** Whether images are being dragged over the chat, which shows where they will go. */
  dragging?: boolean
  /** What the empty field says, in place of asking for a change. */
  placeholder?: string
  /** Whether the message goes to the main chat, which can write several versions of it. */
  versions?: boolean
}>()
const emit = defineEmits<{
  submit: [submission: ChatSubmission]
  stop: []
  error: [message: string]
}>()

/** What the composer lets its owner do. */
interface ComposerField {
  focus: () => void
  draft: () => string
  restoreDraft: (text: string) => boolean
}

const t = useAIMessages()
const versionTexts = useVersionsMessages()
const classes = slotClasses(chatComposerTheme())
const store = useEditorStore()
const { editor, selectedIds } = useSelectionState()
const { providerID } = useAIChat()
const instructions = useInstructionCatalog(() => store)

const composer = useTemplateRef<ComposerField>('composer')
const busy = computed(() => disabled || status === 'submitted' || status === 'streaming')

const drafts = useImageDrafts((message) => emit('error', message))
const references = useLayerReferences(editor, selectedIds)
const { full, images } = drafts
const { canPoint, layers, pointed } = references

function submit(displayText: string) {
  const nodes = references.take()
  const modelText = appendReferencedNodeContext(displayText, nodes)
  emit('submit', { displayText, modelText, nodes, images: drafts.take() })
}

/** Why images dropped now would not be attached, or null when they would. */
const dropRefusal = computed(() => {
  if (busy.value) return t.value.dropImagesAfterReply
  return full.value ? t.value.dropImagesLimit({ count: MAX_IMAGE_ATTACHMENTS }) : null
})

defineExpose({
  focus: () => composer.value?.focus(),
  /** What is typed and not sent. */
  draft: () => composer.value?.draft() ?? '',
  dropFiles(files: File[]) {
    if (dropRefusal.value) emit('error', dropRefusal.value)
    else void drafts.add(files)
  },
  /** Puts an unsent message back with what it carried, unless newer text took its place. */
  restoreDraft({ displayText, images: unsent, nodes }: ChatSubmission) {
    if (composer.value?.restoreDraft(displayText)) {
      drafts.putBack(unsent)
      references.putBack(nodes)
    } else releaseImages(unsent)
  }
})

// "Ask about this" on the canvas points at the selection, once, with the caret ready to type.
watch(
  selectionAskPending(),
  async (asked) => {
    if (!asked) return
    await nextTick()
    if (!takeSelectionAsk()) return
    if (canPoint.value && !pointed.value) references.togglePoint()
    composer.value?.focus()
  },
  { immediate: true }
)

/** The creature the sky shows for this conversation, so the agent looks the same in both places. */
const agent = computed(() => {
  const name = leadAgentName(store)
  return { seed: name, color: colorToCSS(namedAgentColor(store, name)) }
})
/** An installed agent sets its own effort. */
const setsOwnEffort = computed(
  () => providerID.value === 'harness:pi' || providerID.value.startsWith('acp:')
)
const hint = computed(() => {
  const count = versionCount.value
  return versions && count > 1 ? versionTexts.value.placeholder({ count }) : placeholder
})
</script>

<template>
  <ChatComposer
    ref="composer"
    :catalog="instructions.catalog.value"
    :disabled="disabled"
    :placeholder="hint"
    :status="status"
    @paste="drafts.paste"
    @settings="openSettings('agent')"
    @stop="emit('stop')"
    @submit="submit"
    @suggest="instructions.refresh"
  >
    <template #about>
      <ChatAboutRow
        :busy="busy"
        :can-point="canPoint"
        :editor="editor"
        :layers="layers"
        :pointed="pointed"
        :versions="versions"
        @point="references.togglePoint"
        @remove="references.remove"
      />
    </template>
    <template v-if="images.length" #attachment>
      <ImageDraftList :images="images" @remove="drafts.remove" />
    </template>
    <template #leading>
      <IconButton size="sm" :label="t.attachImages" :disabled="busy || full" @click="drafts.choose">
        <icon-hugeicons-image-plus :class="classes.attachIcon" />
      </IconButton>
    </template>
    <template #model>
      <div :class="classes.model">
        <ChatProfileSelect v-bind="agent" />
        <div v-if="!setsOwnEffort" :class="classes.effort"><ChatThinkingSelect /></div>
      </div>
    </template>
    <template #overlay>
      <AppDropOverlay
        shape="field"
        :accepts="!dropRefusal"
        :label="dropRefusal ?? t.dropImagesToAttach"
        :visible="dragging"
      />
    </template>
  </ChatComposer>
</template>
