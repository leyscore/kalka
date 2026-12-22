<script setup lang="ts">
import { computed } from 'vue'

import { useCommentsMessages, useI18n } from '@kalka/vue'

import { agentChanges, restoreBeforeChange } from '@/app/document/versions/bursts'
import { useEditorStore } from '@/app/editor/active-store'
import { whenChanged } from '@/app/home/when'
import { agentTasks, type AgentTask } from '@/app/presence/tasks'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import { commentsPanel } from '@/theme/panel/comments'
import { panelPage } from '@/theme/panel/page'

/**
 * Under the open comments, what agents did about the design: what each said it works on, and its
 * changes, each of which can be put back. A section shows once it has something to say.
 */
const { pageName } = defineProps<{ pageName: (pageId: string) => string }>()
const emit = defineEmits<{ reveal: [task: AgentTask] }>()

const store = useEditorStore()
const messages = useCommentsMessages()
const { locale } = useI18n()
const styles = commentsPanel()
const shared = panelPage()
const tasks = computed(() => agentTasks(store.graph).value)
const changes = computed(() => agentChanges(store.graph).value)
</script>

<template>
  <section v-if="tasks.length" :class="shared.section()">
    <h4 :class="shared.heading()">{{ messages.tasks }}</h4>
    <ul>
      <li v-for="task in tasks" :key="task.id">
        <button
          type="button"
          :class="styles.task()"
          data-slot="agent-task"
          :data-running="task.endedAt === null || undefined"
          :disabled="!task.place"
          @click="emit('reveal', task)"
        >
          <AgentCreature :seed="task.agentName" own-color :class="styles.creature()" />
          <span :class="styles.taskText()">
            <span class="font-medium">{{ task.agentName }}</span> {{ task.text }}
          </span>
          <span :class="styles.taskState()" :data-running="task.endedAt === null || undefined">
            {{ task.endedAt === null ? messages.taskRunning : messages.taskDone }}
          </span>
        </button>
      </li>
    </ul>
  </section>
  <section v-if="changes.length" :class="shared.section()">
    <h4 :class="shared.heading()">{{ messages.agentChanges }}</h4>
    <ul>
      <li
        v-for="change in changes"
        :key="change.id"
        class="flex items-start gap-2 py-1.5"
        data-slot="agent-change"
      >
        <AgentCreature :seed="change.agentName" own-color :class="styles.creature()" />
        <span class="flex min-w-0 flex-1 flex-col items-start gap-0.5">
          <span class="flex w-full text-xs text-surface">
            <span class="min-w-0">
              {{ messages.changeLabel({ name: change.agentName, page: pageName(change.pageId) }) }}
            </span>
            <span :class="styles.time()">{{ whenChanged(change.startedAt, locale) }}</span>
          </span>
          <span class="flex flex-wrap gap-x-3">
            <span :class="styles.note()">{{ messages.edits(change.edits) }}</span>
            <button
              type="button"
              :class="shared.action()"
              @click="restoreBeforeChange(store, change, messages.restoreUndo)"
            >
              {{ messages.restoreBefore }}
            </button>
          </span>
        </span>
      </li>
    </ul>
  </section>
</template>
