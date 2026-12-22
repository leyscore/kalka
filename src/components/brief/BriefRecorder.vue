<script setup lang="ts">
import { useNow } from '@vueuse/core'
import { computed, watch } from 'vue'

import { useAIMessages, useBriefMessages } from '@kalka/vue'

import {
  briefFailure,
  briefSession,
  cancelBrief,
  editBriefMoment,
  removeBriefMoment,
  sendBrief,
  showBriefMoment,
  stopBrief
} from '@/app/brief/walkthrough'
import { useEditorStore } from '@/app/editor/active-store'
import { toast } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { briefRecorder } from '@/theme/brief'

/**
 * The walkthrough brief on the canvas: while it records, a bar above the toolbar with the time,
 * the microphone's level and the layers being shown; once it ends, a card to correct what was
 * heard, moment by moment, before the agent gets it.
 */
const store = useEditorStore()
const messages = useBriefMessages()
const ai = useAIMessages()
const styles = briefRecorder()
const session = briefSession()
const failure = briefFailure()
const now = useNow({ interval: 250 })

/** The brief of this document only: another tab's stays with that tab. */
const current = computed(() => (session.value?.store === store ? session.value : null))
const phase = computed(() => current.value?.phase ?? null)

const elapsed = computed(() => {
  const started = current.value?.startedAt ?? now.value.getTime()
  const seconds = Math.max(0, Math.floor((now.value.getTime() - started) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
})

/** Five bars that rise with the voice, the middle ones most. */
const METER_WEIGHTS = [0.45, 0.75, 1, 0.75, 0.45]
const meter = computed(() => {
  const level = current.value?.level ?? 0
  return METER_WEIGHTS.map((weight) => `${Math.round(3 + level * weight * 13)}px`)
})

const shown = computed(() => current.value?.moments.at(-1)?.nodes ?? [])
const showingLabel = computed(() =>
  shown.value.length > 0
    ? messages.value.showing({ names: shown.value.map((node) => node.name).join(', ') })
    : messages.value.recordingHint
)

const waitingLabel = computed(() => {
  if (phase.value === 'preparing') return messages.value.preparing
  if (phase.value === 'transcribing') return messages.value.transcribing
  return messages.value.starting
})

watch(failure, (reason) => {
  if (!reason) return
  const text = {
    denied: messages.value.failedDenied,
    'no-speech': messages.value.failedNoSpeech,
    model: messages.value.failedModel,
    key: ai.value.dictationKeyRefused,
    unavailable: messages.value.failedUnavailable,
    failed: messages.value.failed
  }[reason]
  toast.error(text)
  failure.value = null
})

function onTextInput(index: number, event: Event) {
  if (event.target instanceof HTMLTextAreaElement) editBriefMoment(index, event.target.value)
}

function send() {
  sendBrief(messages.value.sentTitle)
}
</script>

<template>
  <div v-if="current" :class="styles.root()" data-slot="brief-recorder" :data-phase="phase">
    <div
      v-if="phase === 'recording'"
      :class="styles.bar()"
      role="region"
      :aria-label="messages.recording"
    >
      <span :class="styles.dot()" aria-hidden="true" />
      <span :class="styles.time()">{{ elapsed }}</span>
      <span :class="styles.meter()" aria-hidden="true">
        <span
          v-for="(height, index) in meter"
          :key="index"
          :class="styles.meterBar()"
          :style="{ height }"
        />
      </span>
      <span
        :class="styles.showing()"
        :data-shown="shown.length > 0 || undefined"
        data-slot="brief-showing"
      >
        <icon-hugeicons-cursor-pointer-02 class="size-3 shrink-0" aria-hidden="true" />
        <span :class="styles.showingText()">{{ showingLabel }}</span>
      </span>
      <span :class="styles.count()" data-slot="brief-moments">
        {{ messages.moments(current.moments.length) }}
      </span>
      <AppButton size="xs" data-test-id="brief-cancel" @click="cancelBrief">
        {{ messages.cancel }}
      </AppButton>
      <AppButton
        size="xs"
        color="primary"
        variant="solid"
        data-test-id="brief-finish"
        @click="stopBrief"
      >
        <template #leading><icon-hugeicons-stop class="size-3" /></template>
        {{ messages.finish }}
      </AppButton>
    </div>

    <div
      v-else-if="phase === 'review'"
      :class="styles.card()"
      role="dialog"
      :aria-label="messages.reviewTitle"
      data-slot="brief-review"
    >
      <header :class="styles.cardHeader()">
        <h2 :class="styles.cardTitle()">{{ messages.reviewTitle }}</h2>
        <p :class="styles.cardHint()">{{ messages.reviewHint }}</p>
      </header>
      <ol :class="styles.moments()">
        <li
          v-for="(moment, index) in current.moments"
          :key="moment.at"
          :class="styles.moment()"
          data-slot="brief-moment"
        >
          <span :class="styles.momentNumber()" aria-hidden="true">{{ index + 1 }}</span>
          <div :class="styles.momentBody()">
            <div :class="styles.layers()">
              <Tip v-if="moment.nodes.length > 0" :label="messages.showMoment">
                <button
                  type="button"
                  :class="styles.layer()"
                  data-slot="brief-moment-layers"
                  @click="showBriefMoment(index)"
                >
                  <icon-hugeicons-cursor-pointer-02 class="size-2.5 shrink-0" aria-hidden="true" />
                  <span :class="styles.layerName()">
                    {{ moment.nodes.map((node) => node.name).join(', ') }}
                  </span>
                </button>
              </Tip>
              <span v-else :class="styles.page()">{{ messages.wholePage }}</span>
            </div>
            <textarea
              :value="moment.text"
              :class="styles.text()"
              :aria-label="messages.momentLabel({ number: index + 1 })"
              rows="2"
              data-slot="brief-moment-text"
              @input="onTextInput(index, $event)"
            />
          </div>
          <Tip :label="messages.removeMoment">
            <IconButton
              :label="messages.removeMoment"
              :class="styles.remove()"
              data-test-id="brief-moment-remove"
              @click="removeBriefMoment(index)"
            >
              <icon-hugeicons-cancel-01 />
            </IconButton>
          </Tip>
        </li>
      </ol>
      <footer :class="styles.footer()">
        <AppButton size="sm" data-test-id="brief-discard" @click="cancelBrief">
          {{ messages.cancel }}
        </AppButton>
        <AppButton
          size="sm"
          color="primary"
          variant="solid"
          data-test-id="brief-send"
          @click="send"
        >
          <template #leading><icon-hugeicons-sent class="size-3" /></template>
          {{ messages.send }}
        </AppButton>
      </footer>
    </div>

    <div v-else :class="styles.bar()" role="status" data-slot="brief-waiting">
      <span :class="styles.status()">
        <icon-hugeicons-loading-03 :class="styles.spinner()" aria-hidden="true" />
        {{ waitingLabel }}
      </span>
      <AppButton size="xs" data-test-id="brief-cancel" @click="cancelBrief">
        {{ messages.cancel }}
      </AppButton>
    </div>
  </div>
</template>
