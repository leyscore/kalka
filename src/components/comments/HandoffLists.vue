<script setup lang="ts">
import { computed, ref } from 'vue'

import { documentFrameReviews, handoffLabel, type FrameReviewStatus } from '@kalka/scene-graph'
import { useCommentsMessages } from '@kalka/vue'

import { focusedAnnotation } from '@/app/comments/annotations'
import { useComments } from '@/app/comments/service'
import { useEditorStore } from '@/app/editor/active-store'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { commentsPanel } from '@/theme/panel/comments'
import { panelPage } from '@/theme/panel/page'

/**
 * The comments panel's handoff tab: every annotation of the document, then the frames and
 * sections with a dev status, filtered as Figma's Ready for dev view filters them. Choosing one
 * goes to its layer and selects it.
 */
const store = useEditorStore()
const comments = useComments(store)
const messages = useCommentsMessages()
const { show } = useLeftPanel()
const styles = commentsPanel()
const shared = panelPage()

const annotations = computed(() =>
  comments.handoffThreads.value.flatMap((thread) => {
    const node = thread.anchor.nodeId ? store.graph.getNode(thread.anchor.nodeId) : undefined
    return thread.annotation && node ? [{ thread, node }] : []
  })
)

type Filter = FrameReviewStatus | 'all'
const filter = ref<Filter>('ready')
const filters: Filter[] = ['ready', 'review', 'completed', 'all']

function filterLabel(name: Filter): string {
  if (name === 'ready') return messages.value.statusReady
  if (name === 'review') return messages.value.statusChanged
  if (name === 'completed') return messages.value.statusCompleted
  return messages.value.filterAll
}

const reviews = computed(() => {
  void store.state.sceneVersion
  return documentFrameReviews(store.graph).flatMap((review) => {
    const node = store.graph.getNode(review.nodeId)
    if (!node || (filter.value !== 'all' && review.status !== filter.value)) return []
    return [{ review, node }]
  })
})

function pageName(nodeId: string): string {
  return store.graph.closest(nodeId, (node) => node.type === 'CANVAS')?.name ?? ''
}

async function reveal(nodeId: string) {
  const page = store.graph.closest(nodeId, (node) => node.type === 'CANVAS')
  if (page && store.state.currentPageId !== page.id) await store.switchPage(page.id)
  const bounds = store.graph.getAbsoluteBounds(nodeId)
  store.centerOn(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2, store.state.zoom)
  store.select([nodeId])
}

async function revealAnnotation(threadId: string, nodeId: string) {
  await reveal(nodeId)
  focusedAnnotation.value = threadId
  show('code')
}
</script>

<template>
  <section class="px-4 pb-4">
    <h4 :class="shared.heading()">{{ messages.annotations }}</h4>
    <p v-if="annotations.length === 0" :class="styles.note()" data-slot="comments-panel-empty">
      {{ messages.noAnnotations }}
    </p>
    <ul v-else class="divide-y divide-hairline">
      <li v-for="{ thread, node } in annotations" :key="thread.id" :class="styles.row()">
        <button
          type="button"
          :class="styles.open()"
          data-slot="annotation-row"
          :data-category="thread.annotation?.category"
          @click="revealAnnotation(thread.id, node.id)"
        >
          <span :class="styles.head()">
            <span :class="styles.name()">{{ node.name }}</span>
            <span :class="styles.time()">
              {{ messages.pageLabel({ page: pageName(node.id) }) }}
            </span>
          </span>
          <span v-if="handoffLabel(thread)" :class="styles.text()">{{ handoffLabel(thread) }}</span>
        </button>
      </li>
    </ul>
  </section>
  <section :class="shared.section()">
    <h4 :class="shared.heading()">{{ messages.devStatus }}</h4>
    <div role="radiogroup" :aria-label="messages.devStatus" :class="styles.filters()">
      <button
        v-for="name in filters"
        :key="name"
        type="button"
        role="radio"
        :class="styles.filter()"
        :aria-checked="filter === name"
        :data-filter="name"
        @click="filter = name"
      >
        {{ filterLabel(name) }}
      </button>
    </div>
    <p v-if="reviews.length === 0" :class="styles.note()" data-slot="comments-panel-empty">
      {{ messages.noReady }}
    </p>
    <ul v-else class="divide-y divide-hairline">
      <li v-for="{ review, node } in reviews" :key="review.nodeId" :class="styles.row()">
        <button
          type="button"
          :class="styles.open()"
          data-slot="dev-status-row"
          :data-status="review.status"
          @click="reveal(node.id)"
        >
          <span :class="styles.head()">
            <span :class="styles.name()">{{ node.name }}</span>
            <span :class="styles.time()">{{ filterLabel(review.status) }}</span>
          </span>
          <span :class="styles.note()">
            {{ messages.pageLabel({ page: pageName(node.id) })
            }}<template v-if="review.by">, {{ review.by }}</template>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>
