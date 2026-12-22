<script setup lang="ts">
import { computed, ref } from 'vue'

import type { CommentThread } from '@kalka/scene-graph'
import type { Vector } from '@kalka/scene-graph/primitives'
import { useCommentsMessages } from '@kalka/vue'

import { useCommentInbox } from '@/app/comments/inbox'
import { mayComment, useComments } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import type { AgentTask } from '@/app/presence/tasks'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelTabs from '@/components/ui/tabs/PanelTabs.vue'
import { commentsPanel } from '@/theme/panel/comments'
import { panelPage } from '@/theme/panel/page'

import AgentWorkSections from './AgentWorkSections.vue'
import CommentRow from './CommentRow.vue'
import HandoffLists from './HandoffLists.vue'

/**
 * Comments and what became of them: the document's threads, open, for this person or resolved,
 * with what its agents did under the open ones, and the notes left for developers. Choosing a
 * thread or a task goes to where it is and, for a thread, opens it.
 */
type Tab = 'open' | 'forYou' | 'resolved'

const store = useEditorStore()
const comments = useComments(store)
const inbox = useCommentInbox(store, comments)
const messages = useCommentsMessages()
const styles = commentsPanel()
const shared = panelPage()
const tab = ref<Tab>('open')
/** Whether the notes for developers show in place of the comments. */
const handoff = ref(false)
const tabs = computed<{ value: Tab; label: string }[]>(() => [
  { value: 'open', label: messages.value.open },
  { value: 'forYou', label: messages.value.forYou },
  { value: 'resolved', label: messages.value.resolved }
])

/** For you: the threads with a mention of this person or a reply to them, newest first. */
const forYou = computed(() => {
  const threads: CommentThread[] = []
  for (const { thread } of inbox.notifications.value)
    if (!threads.some((known) => known.id === thread.id)) threads.push(thread)
  return threads
})

const listed = computed(() =>
  tab.value === 'forYou'
    ? forYou.value
    : comments.threads.value.filter((thread) => thread.resolved === (tab.value === 'resolved'))
)
const emptyText = computed(() => {
  if (tab.value === 'resolved') return messages.value.emptyResolved
  return tab.value === 'forYou' ? messages.value.emptyForYou : messages.value.empty
})
const pinsVisible = computed(() => comments.state.value.pinsVisible)

function pageName(pageId: string): string {
  return store.graph.getNode(pageId)?.name ?? ''
}

async function goTo(pageId: string, point: Vector | null) {
  if (store.state.currentPageId !== pageId) await store.switchPage(pageId)
  if (point) store.centerOn(point.x, point.y, Math.max(store.state.zoom, 1))
}

async function reveal(thread: CommentThread) {
  await goTo(thread.anchor.pageId, comments.position(thread))
  comments.open(thread.id)
}

async function revealTask(task: AgentTask) {
  if (task.place) await goTo(task.place.pageId, task.place)
}
</script>

<template>
  <section :class="shared.root()" data-slot="comments-panel" :aria-label="messages.title">
    <header :class="shared.header()">
      <h3 :class="shared.title()">{{ messages.title }}</h3>
      <span
        v-if="inbox.unread.value.length > 0"
        :class="styles.label()"
        data-tone="unread"
        data-slot="comments-unread-count"
      >
        {{ messages.unreadCount({ count: inbox.unread.value.length }) }}
      </span>
      <div :class="shared.actions()">
        <AppButton
          v-if="inbox.unread.value.length > 0"
          size="xs"
          variant="ghost"
          data-slot="comments-mark-all-read"
          @click="inbox.markAllRead()"
        >
          {{ messages.markAllRead }}
        </AppButton>
        <IconButton
          size="xs"
          :label="messages.handoff"
          :active="handoff"
          data-test-id="comments-handoff"
          @click="handoff = !handoff"
        >
          <icon-hugeicons-source-code class="size-3.5" />
        </IconButton>
        <IconButton
          size="xs"
          :label="pinsVisible ? messages.hidePins : messages.showPins"
          data-test-id="comments-toggle-pins"
          @click="comments.togglePins()"
        >
          <icon-hugeicons-eye v-if="pinsVisible" class="size-3.5" />
          <icon-hugeicons-eye-off v-else class="size-3.5" />
        </IconButton>
      </div>
    </header>
    <PanelTabs v-if="!handoff" v-model="tab" :label="messages.title" :tabs="tabs" />
    <div :class="shared.scroll()">
      <HandoffLists v-if="handoff" />
      <template v-else>
        <ul v-if="listed.length" :class="styles.list()">
          <CommentRow
            v-for="thread in listed"
            :key="thread.id"
            :thread="thread"
            :page="pageName(thread.anchor.pageId)"
            :unread="inbox.isUnread(thread)"
            :active="comments.state.value.openThreadId === thread.id"
            :agent-name="comments.agentName.value"
            :editable="mayComment(store)"
            @open="reveal(thread)"
            @ask="comments.ask(thread.id)"
            @resolve="(resolved) => comments.resolve(thread.id, resolved)"
          />
        </ul>
        <div v-else :class="shared.empty()" data-slot="comments-panel-empty">
          <icon-hugeicons-comment-01 class="size-5" aria-hidden="true" />
          <p>{{ emptyText }}</p>
        </div>
        <AgentWorkSections v-if="tab === 'open'" :page-name="pageName" @reveal="revealTask" />
      </template>
    </div>
  </section>
</template>
