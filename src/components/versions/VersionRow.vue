<script setup lang="ts">
import { useI18n } from '@kalka/vue'

import type { HistoryVersion } from '@/app/document/versions/history-source'
import AgentCreature from '@/components/chat/AgentCreature.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import Tip from '@/components/ui/overlay/Tip.vue'
import { versionList } from '@/theme/panel/folder'

/** A version kept beside the file: pressing it opens a preview, Compare and Restore sit beside. */
const { busy, detail, editable, name, time, version } = defineProps<{
  version: HistoryVersion
  name: string
  /** Who made it and how long ago. */
  detail: string
  /** Exactly when, for the tip. */
  time: string
  busy: boolean
  editable: boolean
}>()
const emit = defineEmits<{ preview: []; compare: []; restore: [] }>()

const { panels } = useI18n()
const styles = versionList()
</script>

<template>
  <li :class="styles.row()" data-slot="checkpoint" :data-kind="version.kind">
    <AgentCreature v-if="version.by" :seed="version.by" own-color :class="styles.face()" />
    <icon-hugeicons-bookmark-02
      v-else-if="version.kind === 'named'"
      :class="styles.face()"
      aria-hidden="true"
    />
    <icon-hugeicons-clock-01 v-else :class="styles.face()" aria-hidden="true" />
    <Tip as-child side="right" :label="time">
      <button
        type="button"
        :class="styles.open()"
        data-test-id="checkpoint-preview"
        :disabled="busy"
        @click="emit('preview')"
      >
        <span :class="styles.subject()">{{ name }}</span>
        <span :class="styles.detail()">{{ detail }}</span>
      </button>
    </Tip>
    <IconButton
      size="sm"
      :label="panels.compareAction"
      :class="styles.quiet()"
      data-test-id="checkpoint-compare"
      :disabled="busy"
      @click="emit('compare')"
    >
      <icon-hugeicons-git-compare class="size-3.5" />
    </IconButton>
    <IconButton
      v-if="editable"
      size="sm"
      :label="panels.versionsRestore"
      :class="styles.action()"
      data-test-id="checkpoint-restore"
      :disabled="busy"
      @click="emit('restore')"
    >
      <icon-hugeicons-undo-02 class="size-3.5" />
    </IconButton>
  </li>
</template>
