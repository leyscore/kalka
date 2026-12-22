<script setup lang="ts">
import { useIntervalFn } from '@vueuse/core'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { computed, shallowRef, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { openServerDocumentById } from '@/app/collab/server/documents'
import {
  readServerNotifications,
  refreshServerNotifications,
  serverNotifications,
  serverUnreadNotifications,
  type ServerNotification
} from '@/app/collab/server/notifications'
import { revealCommentThread } from '@/app/comments/service'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

import { SERVER_DATE } from './dates'

/**
 * The bell by the server's files, as Figma's: mentions of this person and replies to their
 * comments, in every file on the server. Opening one opens its file at the thread and marks it
 * read.
 */
const { collaboration, locale } = useI18n()
const { content } = usePopoverUI({ content: 'z-50 flex w-80 flex-col gap-1 p-2' })

const shown = shallowRef(false)
const label = computed(() => {
  const count = serverUnreadNotifications.value
  return count > 0
    ? collaboration.value.serverNotificationsUnread({ count })
    : collaboration.value.serverNotifications
})

function refresh(): void {
  refreshServerNotifications().catch((reason: unknown) => {
    // Signed out or unreachable: the files list says so; the console keeps the reason.
    console.warn('[Kalka server] Could not load notifications', reason)
  })
}
useIntervalFn(refresh, 60_000, { immediateCallback: true })
watch(shown, (isShown) => {
  if (isShown) refresh()
})

/** Marks these read, or all of them. A failure shows as the dots that stay. */
function markRead(ids?: string[]): void {
  readServerNotifications(ids).catch(() => undefined)
}

function titleOf({ reason, from, documentName }: ServerNotification): string {
  const words = { name: from, file: documentName }
  return reason === 'mention'
    ? collaboration.value.serverNotificationMention(words)
    : collaboration.value.serverNotificationReply(words)
}

function follow({ id, documentId, documentName, threadId, read }: ServerNotification): void {
  shown.value = false
  const room = openServerDocumentById(documentId, documentName)
  if (room) void revealCommentThread(room.store, threadId)
  if (!read) markRead([id])
}
</script>

<template>
  <PopoverRoot v-model:open="shown">
    <PopoverTrigger as-child>
      <IconButton
        class="relative size-10 sm:size-8"
        data-test-id="home-notifications"
        :label="label"
      >
        <icon-hugeicons-notification-02 class="size-3.5" />
        <span
          v-if="serverUnreadNotifications > 0"
          class="absolute top-1 right-1 size-2 rounded-full bg-accent"
          aria-hidden="true"
        />
      </IconButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        data-test-id="home-notifications-popover"
        align="end"
        :side-offset="8"
        :class="content"
      >
        <div class="flex items-center justify-between gap-2 px-2 pt-1 pb-1">
          <p class="text-xs font-medium text-surface">{{ collaboration.serverNotifications }}</p>
          <AppButton
            v-if="serverUnreadNotifications > 0"
            data-test-id="home-notifications-read-all"
            size="sm"
            variant="ghost"
            @click="markRead()"
          >
            {{ collaboration.serverNotificationsReadAll }}
          </AppButton>
        </div>
        <p v-if="serverNotifications.length === 0" class="px-2 pb-2 text-xs text-muted">
          {{ collaboration.serverNotificationsEmpty }}
        </p>
        <ul v-else class="flex max-h-96 flex-col overflow-y-auto">
          <li v-for="notification in serverNotifications" :key="notification.id">
            <button
              type="button"
              data-test-id="home-notification"
              class="flex w-full flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left hover:bg-hover focus-visible:bg-hover"
              @click="follow(notification)"
            >
              <span class="flex items-center gap-1.5 text-xs text-surface">
                <span
                  v-if="!notification.read"
                  class="size-1.5 shrink-0 rounded-full bg-accent"
                  aria-hidden="true"
                />
                <span :class="{ 'font-medium': !notification.read }">
                  {{ titleOf(notification) }}
                </span>
              </span>
              <span class="line-clamp-2 text-xs text-muted">{{ notification.excerpt }}</span>
              <time class="text-[11px] text-muted">
                {{ new Date(notification.createdAt).toLocaleString(locale, SERVER_DATE) }}
              </time>
            </button>
          </li>
        </ul>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
