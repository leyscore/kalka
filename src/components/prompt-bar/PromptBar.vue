<script setup lang="ts">
import { useIntervalFn, useTextareaAutosize } from '@vueuse/core'
import { computed, nextTick, ref, watch } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import { useI18n } from '@kalka/vue'

import { isConfigured } from '@/app/ai/chat/storage'
import { dictationLevel } from '@/app/ai/dictation/level'
import { localSpeech } from '@/app/ai/dictation/local/state'
import type { DictationFailure } from '@/app/ai/dictation/types'
import { useDictation } from '@/app/ai/dictation/use'
import { leadAgentName } from '@/app/ai/tools/run'
import { useEditorStore } from '@/app/editor/active-store'
import { namedAgentColor } from '@/app/presence/registry'
import ChatProfileSelect from '@/components/chat/ChatProfileSelect.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { promptBarTheme } from '@/theme/chat/prompt-bar'

/**
 * A field that asks the agent where the person is working: Enter sends, Shift+Enter breaks the
 * line, Escape closes. The microphone fills it with what was said, showing a live wave, a timer
 * and a green edge while it listens; nothing is sent by itself.
 */
const { placeholder, label, large } = defineProps<{
  placeholder: string
  /** The field's accessible name. */
  label: string
  /** Roomier, where the field stands alone in the middle of the canvas. */
  large?: boolean
}>()
const emit = defineEmits<{ submit: [text: string]; cancel: [] }>()
defineSlots<{ context?: () => unknown; actions?: () => unknown }>()

const { ai, locale } = useI18n()
const store = useEditorStore()
const ui = promptBarTheme({ large })
const textarea = ref<HTMLTextAreaElement>()
const input = ref('')
const { triggerResize } = useTextareaAutosize({ element: textarea, input })

// The agent the chat shows for this document, so it looks the same here.
const creatureSeed = computed(() => leadAgentName(store))
const creatureColor = computed(() => colorToCSS(namedAgentColor(store, creatureSeed.value)))

let dictationBase = { before: '', after: '' }
function placeDictation(text: string, final: boolean): void {
  const { before, after } = dictationBase
  const lead = before && text && !/\s$/.test(before) ? ' ' : ''
  const trail = after && text && !/^\s/.test(after) ? ' ' : ''
  input.value = before + lead + text + trail + after
  triggerResize()
  if (!final) return
  void nextTick(() => {
    const caret = (before + lead + text).length
    textarea.value?.focus()
    textarea.value?.setSelectionRange(caret, caret)
  })
}
const problem = ref<DictationFailure | 'unavailable' | null>(null)
const dictation = useDictation({
  lang: () => navigator.language || locale.value,
  onText: (text) => placeDictation(text, false),
  onEnd: (text) => placeDictation(text, true),
  onError: (failure) => {
    placeDictation('', false)
    problem.value = failure
  }
})
watch(input, () => (problem.value = null))

const listening = computed(() => dictation.state.value === 'listening')
const notice = computed<{ kind: 'problem' | 'status'; text: string } | null>(() => {
  switch (problem.value) {
    case 'unavailable':
      return { kind: 'problem', text: ai.value.dictationUnavailable }
    case 'key':
      return { kind: 'problem', text: ai.value.dictationKeyRefused }
    case 'denied':
      return { kind: 'problem', text: ai.value.dictationDenied }
    case 'no-speech':
      return { kind: 'problem', text: ai.value.dictationNoSpeech }
    case 'failed':
      return { kind: 'problem', text: ai.value.dictationFailed }
    case 'model':
      return { kind: 'problem', text: ai.value.dictationModelFailed }
  }
  const state = dictation.state.value
  if (state === 'transcribing') return { kind: 'status', text: ai.value.dictationTranscribing }
  if (state !== 'preparing') return null
  if (dictation.engine.value === 'system') {
    return { kind: 'status', text: ai.value.dictationSystemModelDownloading }
  }
  if (localSpeech.status === 'loading' || localSpeech.totalMB === 0) {
    return { kind: 'status', text: ai.value.dictationModelLoading }
  }
  return {
    kind: 'status',
    text: ai.value.dictationModelDownloading({
      done: Math.round(localSpeech.progress * localSpeech.totalMB),
      total: localSpeech.totalMB
    })
  }
})

// How long it has listened, as m:ss.
const listenedSince = ref(0)
const elapsed = ref(0)
const ticker = useIntervalFn(() => (elapsed.value = Date.now() - listenedSince.value), 250, {
  immediate: false
})
watch(listening, (now) => {
  if (now) {
    listenedSince.value = Date.now()
    elapsed.value = 0
    ticker.resume()
  } else ticker.pause()
})
const timer = computed(() => {
  const seconds = Math.floor(elapsed.value / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})

function startDictation(): void {
  const element = textarea.value
  const caret = element?.selectionStart ?? input.value.length
  const end = element?.selectionEnd ?? caret
  dictationBase = { before: input.value.slice(0, caret), after: input.value.slice(end) }
  problem.value = null
  void dictation.start()
}
function toggleDictation(): void {
  if (dictation.active.value) dictation.stop()
  else startDictation()
}
const dictationLabel = computed(() =>
  dictation.active.value ? ai.value.dictationStop : ai.value.dictate
)

function submit(): void {
  const text = input.value.trim()
  if (!text) return
  if (dictation.active.value) dictation.cancel()
  emit('submit', text)
  input.value = ''
  triggerResize()
}
function handleKeydown(event: KeyboardEvent): void {
  // The canvas's own shortcuts never fire from here.
  event.stopPropagation()
  if (event.code === 'Escape') {
    event.preventDefault()
    if (dictation.active.value) dictation.cancel()
    else emit('cancel')
    return
  }
  if (event.code !== 'Enter' || event.shiftKey || event.isComposing) return
  event.preventDefault()
  submit()
}

defineExpose({
  dictate: startDictation,
  focus: () => textarea.value?.focus(),
  /** What has been typed so far, for a caller that takes the draft elsewhere. */
  draft: () => input.value
})
</script>

<template>
  <form
    :class="ui.root()"
    data-slot="prompt-bar"
    :data-listening="listening"
    @submit.prevent="submit"
    @pointerdown.stop
    @wheel.stop
  >
    <textarea
      ref="textarea"
      v-model="input"
      rows="1"
      data-slot="prompt-bar-input"
      :class="ui.field()"
      :placeholder="listening ? ai.promptBarListening : placeholder"
      :aria-label="label"
      @keydown="handleKeydown"
      @copy.stop
      @cut.stop
      @paste.stop
    />
    <div
      v-if="notice"
      :class="ui.notice()"
      :data-kind="notice.kind"
      :role="notice.kind === 'problem' ? 'alert' : 'status'"
      data-slot="prompt-bar-notice"
    >
      <icon-hugeicons-mic-off-01
        v-if="notice.kind === 'problem'"
        :class="ui.noticeIcon()"
        data-kind="problem"
        aria-hidden="true"
      />
      <icon-hugeicons-download-04 v-else :class="ui.noticeIcon()" aria-hidden="true" />
      <span :class="ui.noticeText()">{{ notice.text }}</span>
    </div>
    <div :class="ui.row()">
      <div v-if="listening" :class="ui.listening()" data-slot="prompt-bar-listening">
        <span :class="ui.wave()" aria-hidden="true">
          <template v-if="dictationLevel.metered">
            <span
              v-for="(level, index) in dictationLevel.levels"
              :key="index"
              :class="ui.waveBar()"
              :style="{ height: `${3 + Math.round(level * 15)}px` }"
            />
          </template>
          <template v-else>
            <span
              v-for="bar in 12"
              :key="bar"
              :class="ui.idleBar()"
              :style="{ '--wave-delay': `${-(bar % 4) * 0.22}s` }"
            />
          </template>
        </span>
        <span :class="ui.timer()" data-slot="prompt-bar-timer">{{ timer }}</span>
      </div>
      <div v-else :class="ui.context()">
        <slot name="context" />
      </div>
      <slot name="actions" />
      <ChatProfileSelect v-if="isConfigured" :seed="creatureSeed" :color="creatureColor" />
      <IconButton
        :label="dictationLabel"
        size="sm"
        data-prompt-bar="dictate"
        :data-dictation="dictation.state.value"
        :aria-pressed="dictation.active.value"
        :class="ui.dictate()"
        @click="toggleDictation"
      >
        <icon-hugeicons-stop v-if="listening" :class="ui.actionIcon()" />
        <icon-hugeicons-mic-01 v-else :class="ui.actionIcon()" />
      </IconButton>
      <IconButton
        :label="ai.sendMessage"
        size="sm"
        type="submit"
        data-prompt-bar="send"
        :class="ui.send()"
        :disabled="!input.trim()"
      >
        <icon-hugeicons-arrow-up-02 :class="ui.actionIcon()" />
      </IconButton>
    </div>
  </form>
</template>
