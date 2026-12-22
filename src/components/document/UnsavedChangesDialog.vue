<script setup lang="ts">
import { useStore } from '@nanostores/vue'
import { useFocus } from '@vueuse/core'
import { computed, shallowRef, useTemplateRef, watch } from 'vue'

import { commonMessages, filesMessages } from '@kalka/vue'

import type { CloseChoice, DocumentsCloseChoice } from '@/app/document/close/controller'
import type { ClosePrompt } from '@/app/document/close/prompt'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppAlertDialogRoot from '@/components/ui/dialog/AppAlertDialogRoot.vue'
import AppDialogFooter from '@/components/ui/dialog/AppDialogFooter.vue'
import AppDialogHeader from '@/components/ui/dialog/AppDialogHeader.vue'
import {
  documentCloseButtonUI,
  documentCloseListStyles,
  documentCloseUI
} from '@/theme/document/close'

const { prompt } = defineProps<{ prompt: ClosePrompt | null }>()
const emit = defineEmits<{ answer: [choice: CloseChoice | DocumentsCloseChoice] }>()

type Answer = CloseChoice | DocumentsCloseChoice

const files = useStore(filesMessages)
const common = useStore(commonMessages)
const confirm = useTemplateRef('confirm')

// Return saves: the main answer takes the keyboard as soon as it is drawn.
useFocus(confirm, { initialValue: true, preventScroll: true })

// The dialog keeps showing the question it asked while it fades out after an answer, so its
// title does not lose the document's name and its buttons do not change under the pointer.
const asked = shallowRef<ClosePrompt | null>(null)
watch(
  () => prompt,
  (next) => {
    if (next) asked.value = next
  },
  { immediate: true }
)

interface Question {
  heading: string
  description: string
  /** The unsaved documents, listed when there are several. */
  documents: string[]
  /** The answer that loses the changes, set apart from the others. */
  discard: { choice: Answer; label: string }
  /** The answers between that one and the main one. */
  others: { choice: Answer; label: string }[]
  save: { choice: Answer; label: string }
}

const question = computed((): Question => {
  const { value: text } = files
  const cancel = { choice: 'cancel', label: common.value.cancel } as const
  if (asked.value?.kind === 'documents') {
    const documents = asked.value.documentNames
    return {
      heading: text.saveAllBeforeClosing({ count: documents.length }),
      description: text.saveAllBeforeClosingDescription,
      documents,
      discard: { choice: 'discard-all', label: text.discardAll },
      others: [cancel, { choice: 'review', label: text.reviewChanges }],
      save: { choice: 'save-all', label: text.saveAll }
    }
  }
  return {
    heading: text.saveBeforeClosing({ name: asked.value?.documentName ?? '' }),
    description: text.saveBeforeClosingDescription,
    documents: [],
    discard: { choice: 'discard', label: text.discard },
    others: [cancel],
    save: { choice: 'save', label: common.value.save }
  }
})
</script>

<template>
  <AppAlertDialogRoot
    data-test-id="unsaved-changes-dialog"
    :open="prompt !== null"
    :size="asked?.kind === 'documents' ? 'md' : 'sm'"
    @update:open="(open) => open || emit('answer', 'cancel')"
  >
    <AppDialogHeader
      :ui="documentCloseUI"
      :show-close="false"
      :heading="question.heading"
      :description="question.description"
    />
    <ul
      v-if="asked?.kind === 'documents'"
      :aria-label="files.unsavedDocuments"
      :class="documentCloseListStyles.list()"
    >
      <li
        v-for="(name, index) in question.documents"
        :key="index"
        :class="documentCloseListStyles.item()"
      >
        <icon-hugeicons-file-01 class="size-3.5 shrink-0 text-muted" aria-hidden="true" />
        <span class="truncate">{{ name }}</span>
      </li>
    </ul>
    <!-- Another kind of question draws its buttons afresh, so the main one takes focus again. -->
    <AppDialogFooter :key="asked?.kind" :ui="documentCloseUI">
      <AppButton
        class="mr-auto"
        variant="outline"
        color="error"
        :ui="documentCloseButtonUI"
        @click="emit('answer', question.discard.choice)"
      >
        {{ question.discard.label }}
      </AppButton>
      <AppButton
        v-for="other in question.others"
        :key="other.choice"
        variant="outline"
        color="neutral"
        :ui="documentCloseButtonUI"
        @click="emit('answer', other.choice)"
      >
        {{ other.label }}
      </AppButton>
      <AppButton
        ref="confirm"
        variant="solid"
        color="primary"
        :ui="documentCloseButtonUI"
        @click="emit('answer', question.save.choice)"
      >
        {{ question.save.label }}
      </AppButton>
    </AppDialogFooter>
  </AppAlertDialogRoot>
</template>
