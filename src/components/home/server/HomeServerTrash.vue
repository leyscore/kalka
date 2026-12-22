<script setup lang="ts">
import { onMounted, shallowRef } from 'vue'

import { useI18n } from '@kalka/vue'

import {
  eraseServerDocument,
  refreshTrash,
  restoreServerDocument,
  trashedDocuments
} from '@/app/collab/server/documents'
import type { TrashedDocument } from '@/app/collab/server/trash-api'
import { errorFacts } from '@/app/runtime/error'
import { toast } from '@/app/shell/ui'
import SettingsGroup from '@/components/settings/layout/SettingsGroup.vue'
import AppButton from '@/components/ui/button/AppButton.vue'
import { AppConfirmationDialog } from '@/components/ui/dialog'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import { filesNote } from '@/theme/home/start'

/**
 * The server's trash: each deleted file with who deleted it and when it goes for good, to
 * restore it or erase it now. Files wait here 30 days.
 */
const { files, common, locale } = useI18n()
const state = shallowRef<'loading' | 'ready' | { failed: string }>('loading')

onMounted(() =>
  refreshTrash().then(
    () => (state.value = 'ready'),
    (reason: unknown) => (state.value = { failed: errorFacts(reason).message })
  )
)

function dayOf(time: number): string {
  return new Date(time).toLocaleDateString(locale.value, { day: 'numeric', month: 'long' })
}

function historyOf({ deletedAt, deletedBy, expiresAt }: TrashedDocument): string {
  const date = dayOf(deletedAt)
  const trashed = deletedBy
    ? files.value.trashedBy({ name: deletedBy, date })
    : files.value.trashedOn({ date })
  return `${trashed} – ${files.value.erasedOn({ date: dayOf(expiresAt) })}`
}

/** Restores or erases a file, saying why when the server refuses. */
function change(document: TrashedDocument, action: (id: string) => Promise<void>): void {
  action(document.id).catch((reason: unknown) => toast.error(errorFacts(reason).message))
}

/** The file Erase asks about; it keeps its name on screen while the dialog closes. */
const toErase = shallowRef<TrashedDocument>()
const asking = shallowRef(false)
function askToErase(document: TrashedDocument): void {
  toErase.value = document
  asking.value = true
}
</script>

<template>
  <AppAlert v-if="typeof state === 'object'" tone="error" :heading="state.failed" />
  <SettingsGroup v-else-if="trashedDocuments.length" data-test-id="home-trash">
    <div
      v-for="document in trashedDocuments"
      :key="document.id"
      class="flex min-h-14 items-center gap-3 px-4 py-2.5 max-sm:flex-wrap"
      :data-trashed="document.name"
    >
      <span
        class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-panel-field text-muted"
      >
        <icon-hugeicons-file-01 class="size-4" />
      </span>
      <div class="flex min-w-0 flex-1 flex-col">
        <span class="truncate text-[13px] font-medium text-surface">{{ document.name }}</span>
        <span class="truncate text-xs text-muted">{{ historyOf(document) }}</span>
      </div>
      <AppButton variant="ghost" @click="askToErase(document)">{{ files.eraseFile }}</AppButton>
      <AppButton variant="outline" @click="change(document, restoreServerDocument)">
        {{ files.restoreFile }}
      </AppButton>
    </div>
  </SettingsGroup>
  <p
    v-else-if="state === 'ready'"
    data-test-id="home-trash-empty"
    :class="filesNote({ kind: 'nothing' })"
  >
    {{ files.trashEmpty }}
  </p>
  <AppConfirmationDialog
    v-model:open="asking"
    tone="danger"
    :heading="files.eraseFile"
    :description="files.eraseFileConfirm({ name: toErase?.name ?? '' })"
    :confirm-label="files.eraseFile"
    :cancel-label="common.cancel"
    @confirm="toErase && change(toErase, eraseServerDocument)"
  />
</template>
