<script setup lang="ts">
import { useTextareaAutosize } from '@vueuse/core'
import type { ChatStatus } from 'ai'
import { TooltipProvider } from 'reka-ui'
import { computed, nextTick, ref, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { localSpeech } from '@/app/ai/dictation/local/state'
import type { DictationFailure } from '@/app/ai/dictation/types'
import { useDictation } from '@/app/ai/dictation/use'
import {
  matchSuggestions,
  suggestionAt,
  type InstructionCatalog,
  type SuggestionQuery
} from '@/app/document/instructions/invoke'
import ChatOptionsMenu from '@/components/chat/ChatOptionsMenu.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import InputGroup from '@/components/ui/input/InputGroup.vue'
import { chatComposerTheme } from '@/theme/chat/composer'
import { chatSuggest } from '@/theme/chat/suggest'

const MAX_SUGGESTIONS = 8
const {
  status,
  disabled = false,
  catalog,
  placeholder
} = defineProps<{
  status: ChatStatus
  disabled?: boolean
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
  /** Something went wrong that the field cannot show itself, such as a refused microphone. */
}>()
const { ai, locale } = useI18n()
const textarea = ref<HTMLTextAreaElement>()
const input = ref('')
const { triggerResize } = useTextareaAutosize({ element: textarea, input, maxHeight: 160 })
const isStreaming = computed(() => disabled || status === 'streaming' || status === 'submitted')
const suggest = chatSuggest()
const ui = chatComposerTheme()
const pending = ref<SuggestionQuery | null>(null)
const activeIndex = ref(0)
const suggestions = computed(() => {
  const query = pending.value
  if (!query) return []
  const names = (query.kind === 'skill' ? catalog?.skills : catalog?.documents) ?? []
  return matchSuggestions(names, query.query).slice(0, MAX_SUGGESTIONS)
})

/** Reads the word the caret is in after each edit or move of the caret. */
function trackSuggestion(): void {
  const element = textarea.value
  const next = element ? suggestionAt(input.value, element.selectionStart) : null
  if (next && !pending.value) emit('suggest')
  if (next?.query !== pending.value?.query) activeIndex.value = 0
  pending.value = next
}

/** Writes the chosen name in place of what was typed, with a space to go on from. */
function accept(name: string): void {
  const query = pending.value
  const element = textarea.value
  if (!query || !element) return
  const sign = query.kind === 'skill' ? '/' : '@'
  const end = element.selectionStart
  const inserted = `${sign}${name} `
  input.value = input.value.slice(0, query.start) + inserted + input.value.slice(end)
  pending.value = null
  void nextTick(() => {
    const caret = query.start + inserted.length
    element.focus()
    element.setSelectionRange(caret, caret)
    triggerResize()
  })
}

/** While the list shows, the arrows move in it and Enter or Tab takes the highlighted name. */
function handleSuggestionKey(event: KeyboardEvent): boolean {
  const count = suggestions.value.length
  if (count === 0 || event.isComposing) return false
  if (event.code === 'ArrowDown' || event.code === 'ArrowUp') {
    const step = event.code === 'ArrowDown' ? 1 : -1
    activeIndex.value = (activeIndex.value + step + count) % count
  } else if (event.code === 'Enter' || event.code === 'Tab') {
    const name = suggestions.value[activeIndex.value]
    if (name) accept(name)
  } else if (event.code === 'Escape') {
    pending.value = null
  } else {
    return false
  }
  event.preventDefault()
  event.stopPropagation()
  return true
}

function handleInputKeydown(event: KeyboardEvent) {
  if (handleSpaceDown(event)) return
  if (handleSuggestionKey(event)) return
  if (event.code !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  const target = event.currentTarget
  if (target instanceof HTMLElement) target.closest('form')?.requestSubmit()
}
function handleSubmit(event: Event) {
  event.preventDefault()
  if (isStreaming.value) return
  const text = input.value.trim()
  if (!text) return
  emit('submit', text)
  input.value = ''
  pending.value = null
  triggerResize()
}
/**
 * Puts back a message that could not be sent, unless something new was typed meanwhile.
 * Returns whether it did.
 */
function restoreDraft(text: string): boolean {
  if (input.value.trim()) return false
  input.value = text
  triggerResize()
  return true
}
/** How long Space must be held in an empty field before dictation starts. */
const HOLD_TO_TALK_MS = 350

/** The text around the caret when dictation began; what is heard goes between the two. */
let dictationBase = { before: '', after: '' }
function placeDictation(text: string, final: boolean): void {
  const { before, after } = dictationBase
  const lead = before && text && !/\s$/.test(before) ? ' ' : ''
  const trail = after && text && !/^\s/.test(after) ? ' ' : ''
  input.value = before + lead + text + trail + after
  triggerResize()
  if (!final) return
  // What was said waits in the field, the caret after it, to be read and sent by hand.
  void nextTick(() => {
    const caret = (before + lead + text).length
    textarea.value?.focus()
    textarea.value?.setSelectionRange(caret, caret)
  })
}
const dictation = useDictation({
  lang: () => navigator.language || locale.value,
  onText: (text) => placeDictation(text, false),
  onEnd: (text) => placeDictation(text, true),
  onError: (failure) => {
    placeDictation('', false)
    dictationProblem.value = failure
  }
})
/**
 * Why dictation stopped, shown in the field itself with what to do about it, rather than as a
 * notice somewhere else on screen. It goes once dictation starts again, or the person types.
 */
const dictationProblem = ref<DictationFailure | 'unavailable' | null>(null)
const dictationProblemText = computed(() => {
  switch (dictationProblem.value) {
    case 'unavailable':
      return ai.value.dictationUnavailable
    case 'denied':
      return ai.value.dictationDenied
    case 'no-speech':
      return ai.value.dictationNoSpeech
    case 'failed':
      return ai.value.dictationFailed
    case 'model':
      return ai.value.dictationModelFailed
    default:
      return null
  }
})
watch(input, () => (dictationProblem.value = null))

/** The first use downloads the model on this device; the field says so, with how far it got. */
const preparingSpeech = computed(() => dictation.state.value === 'preparing')
// macOS reports no progress for its own model, so the field shows no bar for it.
const preparingSystem = computed(() => dictation.engine.value === 'system')
const preparingText = computed(() => {
  if (preparingSystem.value) return ai.value.dictationSystemModelDownloading
  if (localSpeech.status === 'loading') return ai.value.dictationModelLoading
  if (localSpeech.totalMB === 0) return ai.value.dictationModelDownloadingStart
  return ai.value.dictationModelDownloading({
    done: Math.round(localSpeech.progress * localSpeech.totalMB),
    total: localSpeech.totalMB
  })
})
// Without a way to dictate, the microphone still answers a click, with what would make it work.
const canDictate = computed(() => !isStreaming.value)
const dictationLabel = computed(() =>
  dictation.active.value ? ai.value.dictationStop : `${ai.value.dictate}. ${ai.value.dictateHint}`
)
const fieldPlaceholder = computed(() => {
  const state = dictation.state.value
  if (state === 'transcribing') return ai.value.dictationTranscribing
  if (state === 'listening') return ai.value.dictationListening
  return placeholder ?? ai.value.describeChange
})

function startDictation(): void {
  const element = textarea.value
  const caret = element?.selectionStart ?? input.value.length
  const end = element?.selectionEnd ?? caret
  dictationBase = { before: input.value.slice(0, caret), after: input.value.slice(end) }
  pending.value = null
  dictationProblem.value = null
  void dictation.start()
}
function toggleDictation(): void {
  if (dictation.active.value) dictation.stop()
  else startDictation()
}

let holdTimer: ReturnType<typeof setTimeout> | undefined
let holding = false
/**
 * Holding Space in an empty field talks, and letting go stops; a quick press is still a space.
 * A field with text keeps Space for typing.
 */
function handleSpaceDown(event: KeyboardEvent): boolean {
  if (event.code !== 'Space' || event.metaKey || event.ctrlKey || event.altKey) return false
  if (holding || holdTimer !== undefined) {
    event.preventDefault()
    return true
  }
  if (event.repeat || input.value.trim() !== '' || !canDictate.value || dictation.active.value) {
    return false
  }
  event.preventDefault()
  holdTimer = setTimeout(() => {
    holdTimer = undefined
    holding = true
    startDictation()
  }, HOLD_TO_TALK_MS)
  return true
}
function handleInputKeyup(event: KeyboardEvent): void {
  handleSpaceUp(event)
  trackSuggestion()
}
function handleSpaceUp(event: KeyboardEvent): void {
  if (event.code !== 'Space') return
  if (holdTimer !== undefined) {
    clearTimeout(holdTimer)
    holdTimer = undefined
    input.value += ' '
    return
  }
  if (!holding) return
  holding = false
  dictation.stop()
}

defineExpose({ restoreDraft, focus: () => textarea.value?.focus() })
</script>
<template>
  <TooltipProvider>
    <div class="shrink-0 border-t border-border p-2.5">
      <form class="relative" @submit="handleSubmit" @paste.stop="emit('paste', $event)">
        <ul
          v-if="pending && suggestions.length"
          id="chat-suggestions"
          role="listbox"
          :aria-label="pending.kind === 'skill' ? ai.suggestSkills : ai.suggestDocuments"
          data-test-id="chat-suggestions"
          :class="suggest.root()"
        >
          <li :class="suggest.heading()" role="presentation">
            {{ pending.kind === 'skill' ? ai.suggestSkills : ai.suggestDocuments }}
          </li>
          <li
            v-for="(name, index) in suggestions"
            :id="`chat-suggestion-${index}`"
            :key="name"
            role="option"
            :aria-selected="index === activeIndex"
            :data-active="index === activeIndex || undefined"
            :class="suggest.option()"
            @mousedown.prevent="accept(name)"
            @mousemove="activeIndex = index"
          >
            <span :class="suggest.sign()" aria-hidden="true">
              {{ pending.kind === 'skill' ? '/' : '@' }}
            </span>
            <span :class="suggest.name()">{{ name }}</span>
          </li>
        </ul>
        <InputGroup :disabled="isStreaming">
          <template v-if="$slots.about || dictationProblemText || preparingSpeech" #header>
            <slot name="about" />
            <div
              v-if="preparingSpeech"
              :class="ui.dictateProblem()"
              role="status"
              data-test-id="chat-dictation-preparing"
            >
              <icon-hugeicons-download-04 :class="ui.dictatePrepareIcon()" aria-hidden="true" />
              <span :class="ui.dictateProblemText()">
                {{ preparingText }}
                <span :class="ui.dictatePrepareHint()">{{ ai.dictationModelHint }}</span>
              </span>
              <span
                v-if="!preparingSystem"
                :class="ui.dictatePrepareBar()"
                role="progressbar"
                :aria-valuenow="Math.round(localSpeech.progress * 100)"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <span
                  :class="ui.dictatePrepareFill()"
                  :style="{ width: `${Math.round(localSpeech.progress * 100)}%` }"
                />
              </span>
              <IconButton
                :label="ai.dictationCancelDownload"
                :class="ui.dictateProblemClose()"
                data-test-id="chat-dictation-cancel-download"
                @click="dictation.cancel()"
              >
                <icon-hugeicons-cancel-01 aria-hidden="true" />
              </IconButton>
            </div>
            <div
              v-if="dictationProblemText"
              :class="ui.dictateProblem()"
              role="alert"
              data-test-id="chat-dictation-problem"
            >
              <icon-hugeicons-mic-off-01 :class="ui.dictateProblemIcon()" aria-hidden="true" />
              <span :class="ui.dictateProblemText()">{{ dictationProblemText }}</span>
              <AppButton
                v-if="dictationProblem === 'unavailable'"
                size="xs"
                variant="soft"
                :class="ui.dictateProblemAction()"
                data-test-id="chat-dictation-settings"
                @click="emit('settings')"
              >
                {{ ai.dictationOpenSettings }}
              </AppButton>
              <AppButton
                v-else
                size="xs"
                variant="soft"
                :class="ui.dictateProblemAction()"
                data-test-id="chat-dictation-retry"
                @click="startDictation"
              >
                {{ ai.dictationRetry }}
              </AppButton>
              <IconButton
                :label="ai.dictationDismiss"
                :class="ui.dictateProblemClose()"
                data-test-id="chat-dictation-dismiss"
                @click="dictationProblem = null"
              >
                <icon-hugeicons-cancel-01 aria-hidden="true" />
              </IconButton>
            </div>
          </template>
          <template v-if="$slots.attachment" #attachment><slot name="attachment" /></template>

          <textarea
            ref="textarea"
            v-model="input"
            data-test-id="chat-input"
            :placeholder="fieldPlaceholder"
            :disabled="isStreaming"
            rows="2"
            :aria-label="ai.describeChange"
            class="block min-h-12 w-full resize-none overflow-y-auto bg-transparent px-3 pt-2.5 pb-1 text-xs leading-relaxed text-surface outline-none placeholder:text-muted disabled:cursor-not-allowed disabled:opacity-60"
            :aria-controls="suggestions.length ? 'chat-suggestions' : undefined"
            :aria-activedescendant="
              pending && suggestions.length ? `chat-suggestion-${activeIndex}` : undefined
            "
            @keydown="handleInputKeydown"
            @input="trackSuggestion"
            @keyup="handleInputKeyup"
            @click="trackSuggestion"
            @blur="pending = null"
            @copy.stop
            @cut.stop
          />

          <template #leading><slot name="leading" /></template>

          <template #model><slot name="model" /></template>

          <template #actions>
            <IconButton
              :label="dictationLabel"
              size="sm"
              data-test-id="chat-dictate"
              :data-state="dictation.state.value"
              :aria-pressed="dictation.active.value"
              :disabled="!canDictate && !dictation.active.value"
              :class="ui.dictate()"
              @click="toggleDictation"
            >
              <span
                v-if="dictation.state.value === 'listening'"
                :class="ui.dictateWave()"
                aria-hidden="true"
              >
                <span v-for="bar in 3" :key="bar" :class="ui.dictateBar()" />
              </span>
              <icon-hugeicons-mic-01 v-else class="size-3.5" />
            </IconButton>
            <ChatOptionsMenu @settings="emit('settings')" />
            <IconButton
              v-if="isStreaming"
              :label="ai.stopGenerating"
              size="sm"
              data-test-id="chat-stop-button"
              :class="ui.stop()"
              @click="emit('stop')"
            >
              <span :class="ui.stopMark()" />
            </IconButton>
            <IconButton
              v-else
              :label="ai.sendMessage"
              size="sm"
              type="submit"
              data-test-id="chat-send-button"
              :class="ui.send()"
              :disabled="!input.trim()"
            >
              <icon-hugeicons-arrow-up-02 class="size-3.5" />
            </IconButton>
          </template>
        </InputGroup>
        <!-- Over the input while files are dragged onto the chat. -->
        <slot name="overlay" />
      </form>
    </div>
  </TooltipProvider>
</template>
