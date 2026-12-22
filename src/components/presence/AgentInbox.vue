<script setup lang="ts">
import { compact, sumBy } from 'es-toolkit'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, ref } from 'vue'

import { colorToCSS } from '@kalka/scene-graph/color'
import { useI18n } from '@kalka/vue'

import { useAIChat } from '@/app/ai/chat/use'
import { pendingQuestions, type PendingQuestions } from '@/app/ai/questions/queue'
import { useEditorStore } from '@/app/editor/active-store'
import { focusNodesOnTheirPage } from '@/app/editor/selection/focus'
import { clearFinishedWork, finishedWork, type FinishedWork } from '@/app/presence/finished'
import AppButton from '@/components/ui/button/AppButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'
import { agentInboxTheme } from '@/theme/presence/inbox'

/**
 * What the agents wait on the person for, beside the agent button: questions to answer and
 * screens they finished to review. It shows only while something waits; answering opens the
 * questions in the AI panel, reviewing goes to the screens and selects them.
 */
/** Beside the agents' faces, which already say who waits for an answer, only the screens to review. */
const { reviewOnly = false } = defineProps<{ reviewOnly?: boolean }>()
const store = useEditorStore()
const { ai, locale } = useI18n()
const { activeTab } = useAIChat()
const work = finishedWork(store)
const open = ref(false)

const questions = computed(() => (reviewOnly ? [] : pendingQuestions.value))
/** Finished work whose screens are still in the document, newest first. */
const finished = computed(() => {
  void store.state.sceneVersion
  return work.value
    .map((entry) => ({ ...entry, nodeIds: entry.nodeIds.filter((id) => store.graph.getNode(id)) }))
    .filter((entry) => entry.nodeIds.length > 0)
    .toReversed()
})
const toAnswer = computed(() => questions.value.length)
const toReview = computed(() => sumBy(finished.value, (entry) => entry.nodeIds.length))
const urgent = computed(() => toAnswer.value > 0)
const ui = computed(() => agentInboxTheme({ urgent: urgent.value }))
const popover = usePopoverUI({ content: agentInboxTheme().content() })

const TIME_FORMAT: Intl.DateTimeFormatOptions = { timeStyle: 'short' }

function time(entry: FinishedWork): string {
  return new Date(entry.at).toLocaleTimeString(locale.value, TIME_FORMAT)
}

function asker(entry: PendingQuestions): string {
  return entry.agent ? ai.value.questionsFrom({ agent: entry.agent }) : ai.value.questionsFromAgent
}

/** The screens' names, so the person knows which ones before going there. */
function screens(entry: FinishedWork): string {
  return compact(entry.nodeIds.map((id) => store.graph.getNode(id)?.name)).join(', ')
}

function answer(): void {
  open.value = false
  activeTab.value = 'ai'
}

function review(entry: FinishedWork): void {
  open.value = false
  void focusNodesOnTheirPage(store, entry.nodeIds)
}

function reviewedAll(): void {
  clearFinishedWork(store)
  open.value = false
}
</script>

<template>
  <PopoverRoot v-if="toAnswer > 0 || toReview > 0" v-model:open="open">
    <PopoverTrigger as-child>
      <button
        type="button"
        :class="ui.trigger()"
        :aria-label="ai.agentInbox"
        data-test-id="agent-inbox"
      >
        <icon-hugeicons-bubble-chat-question
          v-if="urgent"
          :class="ui.triggerIcon()"
          aria-hidden="true"
        />
        <icon-hugeicons-checkmark-circle-02 v-else :class="ui.triggerIcon()" aria-hidden="true" />
        <span v-if="toAnswer > 0">{{ ai.inboxToAnswerCount({ count: toAnswer }) }}</span>
        <span v-if="toAnswer > 0 && toReview > 0" :class="ui.divider()" aria-hidden="true" />
        <span v-if="toReview > 0">{{ ai.inboxToReviewCount({ count: toReview }) }}</span>
      </button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :class="popover.content"
        :side-offset="6"
        align="end"
        data-test-id="agent-inbox-list"
      >
        <section v-if="questions.length > 0" data-slot="agent-inbox-answer">
          <div :class="ui.sectionHeader()">
            <span :class="ui.sectionTitle()">{{ ai.inboxToAnswer }}</span>
          </div>
          <ul :class="ui.list()">
            <li v-for="(entry, index) in questions" :key="index">
              <button type="button" :class="ui.item()" @click="answer">
                <span :class="ui.dot({ class: 'bg-accent' })" aria-hidden="true" />
                <span :class="ui.itemBody()">
                  <span :class="ui.itemTitle()">{{ asker(entry) }}</span>
                  <span :class="ui.itemDetail()">{{ entry.questions[0]?.question }}</span>
                </span>
                <span v-if="entry.questions.length > 1" :class="ui.time()">
                  {{ ai.questionStepShort({ current: 1, total: entry.questions.length }) }}
                </span>
              </button>
            </li>
          </ul>
        </section>
        <section v-if="finished.length > 0" data-slot="agent-inbox-review">
          <div :class="ui.sectionHeader()">
            <span :class="ui.sectionTitle()">{{ ai.inboxToReview }}</span>
            <AppButton
              size="sm"
              variant="ghost"
              color="neutral"
              data-test-id="agent-inbox-reviewed"
              @click="reviewedAll"
            >
              {{ ai.inboxMarkAllReviewed }}
            </AppButton>
          </div>
          <ul :class="ui.list()">
            <li v-for="entry in finished" :key="entry.id">
              <button
                type="button"
                :class="ui.item()"
                data-slot="agent-inbox-finished"
                @click="review(entry)"
              >
                <span
                  :class="ui.dot()"
                  :style="{ background: colorToCSS(entry.color) }"
                  aria-hidden="true"
                />
                <span :class="ui.itemBody()">
                  <span :class="ui.itemTitle()">
                    {{ ai.inboxFinished({ agent: entry.agentName }) }}
                  </span>
                  <span :class="ui.itemDetail()">{{ screens(entry) }}</span>
                </span>
                <time :class="ui.time()">{{ time(entry) }}</time>
              </button>
            </li>
          </ul>
        </section>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
