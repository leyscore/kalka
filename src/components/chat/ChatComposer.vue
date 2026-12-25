<script setup lang="ts">
import { useTextareaAutosize, whenever } from '@vueuse/core'
import type { ChatStatus } from 'ai'
import { TooltipProvider } from 'reka-ui'
import { computed, ref, useTemplateRef } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { InstructionCatalog } from '@/app/document/instructions/invoke'
import IconButton from '@/components/ui/button/IconButton.vue'
import InputGroup from '@/components/ui/input/InputGroup.vue'
import { slotClasses } from '@/components/ui/styles'
import { chatComposerTheme } from '@/theme/chat/composer'

import DictationDownload from './input/DictationDownload.vue'
import DictationNotice from './input/DictationNotice.vue'
import { writeField } from './input/field'
import SuggestionList from './input/SuggestionList.vue'
import { useDictationField } from './input/useDictationField'
import { useSuggestions } from './input/useSuggestions'

/** The field a message is written or said in; what it carries comes through the slots. */
const {
  catalog,
  disabled = false,
  label,
  placeholder,
  status
} = defineProps<{
  status: ChatStatus
  disabled?: boolean
  /** What the field is for, read aloud; asking for a change by default. */
  label?: string
  /** What the empty field says, when it asks for something other than a change. */
  placeholder?: string
  /** The skills offered after a slash and the documents offered after an at sign. */
  catalog?: InstructionCatalog
}>()
const emit = defineEmits<{
  submit: [text: string]
  stop: []
  settings: []
  paste: [event: ClipboardEvent]
  /** A slash or an at sign was just typed: the catalog is about to be shown. */
  suggest: []
  /** Something is typed or said in the field. */
  write: []
}>()

const TALLEST_FIELD = 160
const t = useAIMessages()
const classes = slotClasses(chatComposerTheme())
const busy = computed(() => disabled || status === 'submitted' || status === 'streaming')

const text = ref('')
const element = useTemplateRef<HTMLTextAreaElement>('textarea')
const { triggerResize: resize } = useTextareaAutosize({
  element,
  input: text,
  maxHeight: TALLEST_FIELD
})
const field = { element, text, resize }
whenever(text, () => emit('write'))
const { offer, highlighted, track, accept, close, takesKey } = useSuggestions(
  field,
  () => catalog,
  () => emit('suggest')
)
const dictation = useDictationField(field, () => !busy.value)
const { active: dictating, problem, state: dictationState } = dictation

const hint = computed(() => {
  if (dictationState.value === 'listening') return t.value.dictationListening
  if (dictationState.value === 'transcribing') return t.value.dictationTranscribing
  return placeholder ?? t.value.describeChange
})
const dictateLabel = computed(() =>
  dictating.value ? t.value.dictationStop : `${t.value.dictate}. ${t.value.dictateHint}`
)

function startDictation() {
  close()
  dictation.start()
}
function toggleDictation() {
  if (!dictating.value) close()
  dictation.toggle()
}

function send() {
  const message = text.value.trim()
  if (busy.value || !message) return
  emit('submit', message)
  close()
  writeField(field, '')
}
function onKeydown(event: KeyboardEvent) {
  if (dictation.hold.press(event) || takesKey(event)) return
  if (event.code === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    send()
  }
}
function onKeyup(event: KeyboardEvent) {
  dictation.hold.release(event)
  track()
}

defineExpose({
  focus: () => element.value?.focus(),
  /** What is typed and not sent. */
  draft: () => text.value,
  /** Adds `words` after what is typed, with the caret behind them. */
  insert(words: string) {
    const typed = text.value.trimEnd()
    const message = typed ? `${typed} ${words}` : words
    writeField(field, message, message.length)
  },
  /** Puts an unsent message back unless something was typed since; returns whether it did. */
  restoreDraft(message: string): boolean {
    if (text.value.trim()) return false
    writeField(field, message)
    return true
  }
})
</script>

<template>
  <TooltipProvider>
    <div :class="classes.root">
      <form :class="classes.form" @paste.stop="emit('paste', $event)" @submit.prevent="send">
        <SuggestionList
          v-if="offer"
          v-model:highlighted="highlighted"
          v-bind="offer"
          @accept="accept"
        />
        <InputGroup :disabled="busy">
          <template v-if="$slots.about || problem || dictationState === 'preparing'" #header>
            <slot name="about" />
            <DictationDownload
              v-if="dictationState === 'preparing'"
              :measured="dictation.measured.value"
              @cancel="dictation.cancel"
            />
            <DictationNotice
              v-if="problem"
              :problem="problem"
              @retry="startDictation"
              @settings="emit('settings')"
              @dismiss="problem = null"
            />
          </template>
          <template v-if="$slots.attachment" #attachment><slot name="attachment" /></template>

          <textarea
            ref="textarea"
            v-model="text"
            data-test-id="chat-input"
            rows="2"
            :class="classes.text"
            :aria-label="label ?? t.describeChange"
            :aria-controls="offer ? 'chat-suggestions' : undefined"
            :aria-activedescendant="offer ? `chat-suggestion-${highlighted}` : undefined"
            :disabled="busy"
            :placeholder="hint"
            @input="track"
            @click="track"
            @keydown="onKeydown"
            @keyup="onKeyup"
            @blur="close"
            @cut.stop
            @copy.stop
          />

          <template #leading><slot name="leading" /></template>
          <template #model><slot name="model" /></template>
          <template #actions>
            <slot name="options" />
            <IconButton
              data-test-id="chat-dictate"
              size="sm"
              :class="classes.dictate"
              :label="dictateLabel"
              :aria-pressed="dictating"
              :data-state="dictationState"
              :disabled="busy && !dictating"
              @click="toggleDictation"
            >
              <span
                v-if="dictationState === 'listening'"
                aria-hidden="true"
                :class="classes.dictateWave"
              >
                <span v-for="bar in 3" :key="bar" :class="classes.dictateBar" />
              </span>
              <icon-hugeicons-mic-01 v-else :class="classes.toolIcon" />
            </IconButton>
            <IconButton
              v-if="busy"
              data-test-id="chat-stop-button"
              size="sm"
              :class="classes.stop"
              :label="t.stopGenerating"
              @click="emit('stop')"
            >
              <span :class="classes.stopMark" />
            </IconButton>
            <!-- An empty field has nothing to send: the microphone is alone until something is written. -->
            <IconButton
              v-else-if="text.trim()"
              data-test-id="chat-send-button"
              type="submit"
              size="sm"
              :class="classes.send"
              :label="t.sendMessage"
            >
              <icon-hugeicons-arrow-up-02 :class="classes.toolIcon" />
            </IconButton>
          </template>
        </InputGroup>
        <!-- Over the field while files are dragged onto the chat. -->
        <slot name="overlay" />
      </form>
    </div>
  </TooltipProvider>
</template>
