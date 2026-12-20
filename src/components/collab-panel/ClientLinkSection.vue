<script setup lang="ts">
import { computed } from 'vue'

import { selectTarget, useCollaborationMessages, useCommonMessages } from '@kalka/vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { useClientLink } from '@/app/prototype/share/use'
import { openSettings } from '@/app/settings/open'
import { openExternalLink } from '@/app/shell/ui'
import { useCollabPanelContext } from '@/components/collab-panel/context'
import AppButton from '@/components/ui/button/AppButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/**
 * Share › Public link: a prototype of the page a client opens in a browser without an account,
 * comments on, and tries the shared settings on. Only a file on a Kalka server has one.
 */
const collab = useCollabPanelContext()
const messages = useCollaborationMessages()
const common = useCommonMessages()
const store = useActiveEditorStoreRef()
const documentId = computed(() =>
  collab.inServerRoom && collab.state.roomId ? collab.state.roomId : null
)
const open = computed(() => collab.popoverOpen)
const link = useClientLink(documentId, store, open)

const available = computed(() => documentId.value !== null && !collab.viewOnly)
const hint = computed(() => {
  if (available.value) return messages.value.clientLinkDescription
  if (collab.serverName) {
    // A file shared in a room of its own goes to the server once its room is left.
    const server = collab.serverName
    return collab.state.inRoom && !collab.inServerRoom
      ? messages.value.clientLinkLeaveRoomFirst({ server })
      : messages.value.clientLinkNeedsServer({ server })
  }
  return messages.value.clientLinkNeedsAccount
})
const problem = computed(() => {
  const kind = link.problem.value
  if (kind === 'empty') return messages.value.clientLinkEmpty
  if (kind === 'too-large') return messages.value.clientLinkTooLarge
  if (kind === 'failed') return messages.value.clientLinkFailed
  return null
})

/** When the prototype was last sent: the time today, the date before. */
const sentAt = computed(() => {
  const at = link.status.value.updatedAt
  if (!at) return null
  const date = new Date(at)
  const today = date.toDateString() === new Date().toDateString()
  const time = new Intl.DateTimeFormat(
    undefined,
    today ? { timeStyle: 'short' } : { dateStyle: 'medium' }
  )
  return messages.value.clientLinkUpdated({ time: time.format(date) })
})

const enabled = computed({
  get: () => link.enabled.value,
  set: (on: boolean) => {
    // Turning the link on copies it; the Copy button shows it.
    void link.setEnabled(on)
  }
})

const live = computed({
  get: () => link.live.value,
  set: (on: boolean) => {
    link.live.value = on
  }
})

function copy(): void {
  link.copyLink()
}

function openLink(): void {
  const url = link.status.value.url
  if (url) void openExternalLink(url)
}
</script>

<template>
  <section
    class="mt-3 rounded-xl bg-panel-field p-2.5"
    data-slot="client-link"
    :data-enabled="link.enabled.value || undefined"
    :aria-label="messages.clientLinkTitle"
  >
    <div class="flex items-center justify-between gap-2">
      <span class="flex items-center gap-1.5 text-xs font-medium text-surface">
        <icon-hugeicons-globe-02 class="size-3.5 text-muted" aria-hidden="true" />
        {{ messages.clientLinkSwitch }}
      </span>
      <AppSwitch
        v-model="enabled"
        :label="messages.clientLinkSwitch"
        :disabled="!available || link.busy.value !== null"
        data-slot="client-link-switch"
      />
    </div>
    <p class="mt-1 text-[11px] text-muted">
      {{ link.busy.value === 'publish' ? messages.clientLinkPublishing : hint }}
    </p>
    <AppButton
      v-if="!available && !collab.serverName"
      variant="soft"
      class="mt-2 w-full justify-center"
      data-slot="client-link-sign-in"
      @click="openSettings('server')"
    >
      <template #leading><icon-hugeicons-login-03 class="size-3" /></template>
      {{ messages.clientLinkSignIn }}
    </AppButton>

    <template v-if="link.enabled.value && link.status.value.url">
      <div class="mt-2 flex items-center gap-1.5">
        <AppInput
          :model-value="link.status.value.url"
          readonly
          :aria-label="messages.clientLinkTitle"
          data-slot="client-link-url"
          class="min-w-0 flex-1"
          @focus="selectTarget($event)"
        />
        <AppButton
          color="primary"
          variant="solid"
          data-slot="client-link-copy"
          :aria-label="messages.clientLinkCopy"
          @click="copy"
        >
          <template #leading>
            <icon-hugeicons-check v-if="link.copied.value" class="size-3" />
            <icon-hugeicons-copy v-else class="size-3" />
          </template>
          {{ link.copied.value ? common.copied : messages.clientLinkCopy }}
        </AppButton>
      </div>
      <p class="mt-2 flex flex-wrap gap-x-3 text-[11px] text-muted" data-slot="client-link-meta">
        <span>{{ sentAt }}</span>
        <span>{{ messages.clientLinkComments({ count: link.status.value.comments }) }}</span>
      </p>
      <div class="mt-2 grid grid-cols-2 gap-1.5">
        <AppButton variant="soft" data-slot="client-link-open" @click="openLink">
          <template #leading><icon-hugeicons-link-square-02 class="size-3" /></template>
          {{ messages.clientLinkOpen }}
        </AppButton>
        <AppButton
          variant="soft"
          :loading="link.busy.value === 'publish'"
          data-slot="client-link-update"
          @click="link.publish"
        >
          <template #leading><icon-hugeicons-refresh-cw class="size-3" /></template>
          {{ messages.clientLinkUpdate }}
        </AppButton>
      </div>
      <div
        class="mt-2.5 flex items-start justify-between gap-3 border-t border-border/60 pt-2.5"
        data-slot="client-link-live"
      >
        <div class="flex min-w-0 flex-col gap-0.5">
          <span class="text-xs font-medium text-surface">{{ messages.clientLinkLive }}</span>
          <span class="text-[11px] text-muted">{{ messages.clientLinkLiveHint }}</span>
        </div>
        <AppSwitch
          v-model="live"
          :label="messages.clientLinkLive"
          data-slot="client-link-live-switch"
        />
      </div>
      <div class="mt-2 grid grid-cols-2 gap-1.5">
        <AppButton variant="soft" data-slot="client-link-embed" @click="link.copyEmbedCode">
          <template #leading>
            <icon-hugeicons-check v-if="link.embedCopied.value === 'code'" class="size-3" />
            <icon-hugeicons-source-code v-else class="size-3" />
          </template>
          {{ link.embedCopied.value === 'code' ? common.copied : messages.clientLinkEmbed }}
        </AppButton>
        <AppButton variant="soft" data-slot="client-link-embed-url" @click="link.copyEmbedLink">
          <template #leading>
            <icon-hugeicons-check v-if="link.embedCopied.value === 'link'" class="size-3" />
            <icon-hugeicons-link-04 v-else class="size-3" />
          </template>
          {{ link.embedCopied.value === 'link' ? common.copied : messages.clientLinkEmbedLink }}
        </AppButton>
      </div>
      <p class="mt-1.5 text-[11px] text-muted">{{ messages.clientLinkEmbedHint }}</p>
    </template>

    <p
      v-if="problem"
      class="mt-1.5 text-[11px] text-error"
      role="alert"
      data-slot="client-link-problem"
    >
      {{ problem }}
    </p>
  </section>
</template>
