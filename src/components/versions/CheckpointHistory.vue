<script setup lang="ts">
import { ref, useTemplateRef } from 'vue'

import { useI18n } from '@kalka/vue'

import { checkpointTime } from '@/app/document/versions/checkpoints/time'
import { compareStates } from '@/app/document/versions/compare'
import {
  useDeviceHistory,
  useServerHistory,
  type HistoryVersion
} from '@/app/document/versions/history-source'
import { useNamedVersionFocus } from '@/app/document/versions/save-request'
import { useEditorStore } from '@/app/editor/active-store'
import { whenChanged } from '@/app/home/when'
import { toast } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppConfirmationDialog from '@/components/ui/dialog/AppConfirmationDialog.vue'
import AppAlert from '@/components/ui/feedback/AppAlert.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import { versionList } from '@/theme/panel/folder'
import { panelPage } from '@/theme/panel/page'

import VersionRow from './VersionRow.vue'

/**
 * The version history of a document Git does not keep: versions kept while it is edited and
 * versions named here, each with a preview to look at first and a restore. A server file's are
 * the server's, shared by everyone who can open it; any other file's are kept on this device.
 */
const { serverRoomId = null } = defineProps<{ serverRoomId?: string | null }>()
const { locale, panels } = useI18n()
const store = useEditorStore()
const source = serverRoomId ? useServerHistory(store, () => serverRoomId) : useDeviceHistory(store)
const { list } = source
const styles = versionList()
const shared = panelPage()
const name = ref('')
const busy = ref<string | null>(null)
const error = ref('')
useNamedVersionFocus(useTemplateRef<HTMLElement>('nameForm'))

const timeOf = (version: HistoryVersion) => checkpointTime(version, locale.value)

async function act(id: string, action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = id
  error.value = ''
  try {
    await action()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = null
  }
}

function saveNamed() {
  const label = name.value.trim()
  if (!label) return
  void act('name', async () => {
    await source.save(label)
    name.value = ''
  })
}

function title(version: HistoryVersion): string {
  if (version.kind !== 'auto' && version.label) return version.label
  return panels.value.versionsAutoSaved
}

function detail(version: HistoryVersion): string {
  const time = whenChanged(version.createdAt, locale.value)
  return version.by ? panels.value.versionsBy({ time, name: version.by }) : time
}

function preview(version: HistoryVersion) {
  const time = timeOf(version)
  void act(version.id, () =>
    source.preview(
      version,
      `${store.state.documentName} (${panels.value.versionsPreviewing({ time })})`
    )
  )
}

/** Compares a version with what is on screen, as Figma's Compare changes does. */
function compare(version: HistoryVersion) {
  const time = timeOf(version)
  void act(version.id, async () =>
    compareStates({
      before: await source.read(version),
      after: store.graph,
      beforeLabel: panels.value.versionsPreviewing({ time }),
      afterLabel: panels.value.compareNow,
      afterIsOpen: true
    })
  )
}

/** The version a restore waits on: restoring replaces the canvas, so it asks first. */
const pendingRestore = ref<HistoryVersion | null>(null)
const confirmingRestore = ref(false)

function askRestore(version: HistoryVersion) {
  pendingRestore.value = version
  confirmingRestore.value = true
}

function confirmRestore() {
  const version = pendingRestore.value
  pendingRestore.value = null
  if (version) restore(version)
}

function restore(version: HistoryVersion) {
  const time = timeOf(version)
  void act(version.id, async () => {
    await source.restore(version, panels.value.versionsBeforeRestoreAt({ time }))
    toast.info(panels.value.versionsRestoredAt({ time }))
  })
}
</script>

<template>
  <section :class="shared.root()" data-test-id="checkpoint-history">
    <form
      v-if="!store.state.viewOnly"
      ref="nameForm"
      :class="styles.form()"
      @submit.prevent="saveNamed"
    >
      <AppInput
        v-model="name"
        tone="panel"
        :aria-label="panels.versionsNameLabel"
        :placeholder="panels.versionsNameLabel"
        data-test-id="checkpoint-name"
      />
      <AppButton
        type="submit"
        size="sm"
        color="primary"
        variant="solid"
        class="self-start"
        :disabled="!name.trim()"
        :loading="busy === 'name'"
        data-test-id="checkpoint-save"
      >
        {{ panels.versionsNameSave }}
      </AppButton>
      <p :class="styles.hint()">
        {{ source.where === 'server' ? panels.versionsServerHint : panels.versionsAutoHint }}
      </p>
    </form>
    <h4 :class="[shared.heading(), 'px-4']">{{ panels.versionsAuto }}</h4>
    <ol v-if="list.length" :class="styles.list()">
      <VersionRow
        v-for="checkpoint in list"
        :key="checkpoint.id"
        :version="checkpoint"
        :name="title(checkpoint)"
        :detail="detail(checkpoint)"
        :time="timeOf(checkpoint)"
        :busy="busy !== null"
        :editable="!store.state.viewOnly"
        @preview="preview(checkpoint)"
        @compare="compare(checkpoint)"
        @restore="askRestore(checkpoint)"
      />
    </ol>
    <p v-else class="px-4 pb-4 text-xs text-muted">{{ panels.versionsAutoNone }}</p>
    <AppAlert v-if="error" tone="error" :heading="error" class="mx-4 mb-3" />
    <AppConfirmationDialog
      v-model:open="confirmingRestore"
      :heading="
        panels.versionsRestoreConfirmTitle({
          time: pendingRestore ? timeOf(pendingRestore) : ''
        })
      "
      :description="panels.versionsRestoreConfirmDescription"
      :cancel-label="panels.versionsCancel"
      :confirm-label="panels.versionsRestore"
      @confirm="confirmRestore"
      @cancel="pendingRestore = null"
    />
  </section>
</template>
