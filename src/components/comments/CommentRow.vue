<script setup lang="ts">
import { computed } from 'vue'

import type { CommentThread } from '@kalka/scene-graph'
import { useCommentsMessages, useI18n } from '@kalka/vue'

import { whenChanged } from '@/app/home/when'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { commentsPanel } from '@/theme/panel/comments'
import { panelPage } from '@/theme/panel/page'

/** A thread in the comments panel: its first message, where it stands, and what to do about it. */
const { thread, page, unread, active, agentName, editable } = defineProps<{
  thread: CommentThread
  page: string
  unread: boolean
  /** It is the thread open on the canvas. */
  active: boolean
  /** The agent the thread can be handed to. */
  agentName: string
  editable: boolean
}>()
const emit = defineEmits<{ open: []; ask: []; resolve: [resolved: boolean] }>()

const messages = useCommentsMessages()
const { locale } = useI18n()
const styles = commentsPanel()
const shared = panelPage()

const first = computed(() => thread.messages[0])
const stands = computed(() =>
  thread.agent && !thread.resolved
    ? messages.value[thread.agent.state]({ name: thread.agent.name })
    : null
)
</script>

<template>
  <li :class="styles.row()">
    <button
      type="button"
      :class="styles.open()"
      data-slot="comments-panel-thread"
      :data-open="active || undefined"
      :data-unread="unread || undefined"
      @click="emit('open')"
    >
      <span :class="styles.head()">
        <span v-if="unread" :class="styles.dot()" data-slot="comment-unread-dot">
          <span class="sr-only">{{ messages.unread }}</span>
        </span>
        <AgentCreature :seed="first.author.name" own-color :class="styles.creature()" />
        <span :class="styles.name()">{{ first.author.name }}</span>
        <span v-if="first.author.client" :class="styles.label()" data-slot="client-label">
          {{ messages.clientLabel }}
        </span>
        <time :datetime="new Date(first.createdAt).toISOString()" :class="styles.time()">
          {{ whenChanged(first.createdAt, locale) }}
        </time>
      </span>
      <span :class="styles.text()">{{ first.text }}</span>
      <span :class="styles.note()">
        {{ messages.pageLabel({ page })
        }}<template v-if="thread.messages.length > 1"
          >,
          <span data-slot="comments-panel-replies">{{
            messages.replies(thread.messages.length - 1)
          }}</span></template
        >
      </span>
      <span v-if="stands" :class="styles.note()" :data-state="thread.agent?.state">
        {{ stands }}
      </span>
    </button>
    <div v-if="editable" :class="styles.actions()">
      <template v-if="!thread.resolved">
        <button type="button" :class="shared.action()" @click="emit('open')">
          {{ messages.reply }}
        </button>
        <button
          v-if="!thread.agent"
          type="button"
          :class="shared.action()"
          data-slot="comment-ask"
          @click="emit('ask')"
        >
          {{ messages.askName({ name: agentName }) }}
        </button>
      </template>
      <IconButton
        size="xs"
        :label="thread.resolved ? messages.reopen : messages.resolve"
        :class="styles.resolve()"
        data-test-id="comment-resolve"
        @click="emit('resolve', !thread.resolved)"
      >
        <icon-hugeicons-undo-02 v-if="thread.resolved" class="size-3.5" />
        <icon-hugeicons-checkmark-circle-02 v-else class="size-3.5" />
      </IconButton>
    </div>
  </li>
</template>
