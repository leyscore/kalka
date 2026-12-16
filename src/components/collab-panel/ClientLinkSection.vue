<script setup lang="ts">
import { computed } from 'vue'

import { selectTarget, useCollaborationMessages } from '@kalka/vue'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import { useClientLink } from '@/app/prototype/share/use'
import { openExternalLink, toast } from '@/app/shell/ui'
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
const store = useActiveEditorStoreRef()
const documentId = computed(() =>
  collab.inServerRoom && collab.state.roomId ? collab.state.roomId : null
)
const open = computed(() => collab.popoverOpen)
const link = useClientLink(documentId, store, open)

const available = computed(() => documentId.value !== null && !collab.viewOnly)
const hint = computed(() => {
  if (available.value) return messages.value.clientLinkDescription
  if (collab.serverName) return messages.value.clientLinkNeedsServer({ server: collab.serverName })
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
    void link.setEnabled(on).then(() => {
      if (on && link.enabled.value) toast.info(messages.value.clientLinkCopied)
      return undefined
    })
  }
})

function copy(): void {
  link.copyLink()
  toast.info(messages.value.clientLinkCopied)
}

function openLink(): void {
  const url = link.status.value.url
  if (url) void openExternalLink(url)
}
</script>

<template>
  <section
    class="mt-3 border-t border-border pt-3"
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
          {{ messages.clientLinkCopy }}
        </AppButton>
      </div>
      <div class="mt-1.5 flex items-center gap-1 text-[11px] text-muted">
        <span class="flex min-w-0 flex-1 gap-2 truncate" data-slot="client-link-meta">
          <span>{{ sentAt }}</span>
          <span>{{ messages.clientLinkComments({ count: link.status.value.comments }) }}</span>
        </span>
        <AppButton variant="ghost" data-slot="client-link-open" @click="openLink">
          {{ messages.clientLinkOpen }}
        </AppButton>
        <AppButton
          variant="ghost"
          :loading="link.busy.value === 'publish'"
          data-slot="client-link-update"
          @click="link.publish"
        >
          {{ messages.clientLinkUpdate }}
        </AppButton>
      </div>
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
