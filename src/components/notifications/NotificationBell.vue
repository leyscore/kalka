<script setup lang="ts">
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ref, watch } from 'vue'

import { useI18n } from '@kalka/vue'

import { useNotificationMessages } from '@/app/i18n/notifications'
import { toast, type NotificationEntry, type ToastAction } from '@/app/shell/ui'
import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { usePopoverUI } from '@/components/ui/overlay/popover'

/**
 * The bell left of Share: notifications wait here once their toast has gone, newest first, with
 * the actions they still offer. Opening it reads them all.
 */
const { buttonClass } = defineProps<{ buttonClass?: string }>()

const { settings, locale } = useI18n()
const messages = useNotificationMessages()
const cls = usePopoverUI({ content: 'z-50 flex w-80 max-w-[calc(100vw-1.5rem)] flex-col p-1' })
const open = ref(false)

watch(open, (isOpen) => {
  if (!isOpen) toast.markAllRead()
})

const TIME_FORMAT: Intl.DateTimeFormatOptions = { timeStyle: 'short' }

function time(entry: NotificationEntry): string {
  return new Date(entry.time).toLocaleTimeString(locale.value, TIME_FORMAT)
}

function run(entry: NotificationEntry, action: ToastAction) {
  open.value = false
  toast.act(entry.id, action)
}
</script>

<template>
  <PopoverRoot v-model:open="open">
    <PopoverTrigger as-child>
      <IconButton
        :label="
          toast.unread.value > 0
            ? messages.notificationsUnread({ count: toast.unread.value })
            : settings.notifications
        "
        side="bottom"
        data-test-id="notification-bell"
        :active="open"
        :class="['relative', buttonClass]"
      >
        <icon-hugeicons-notification-01 class="size-[15px]" />
        <span
          v-if="toast.unread.value > 0"
          data-slot="notification-badge"
          aria-hidden="true"
          class="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-accent px-1 text-[9px] leading-none font-semibold text-white tabular-nums"
        >
          {{ toast.unread.value > 9 ? '9+' : toast.unread.value }}
        </span>
      </IconButton>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        :class="cls.content"
        :side-offset="6"
        align="end"
        data-test-id="notification-list"
      >
        <div class="flex items-center justify-between px-2 pt-1.5 pb-1">
          <span class="text-xs font-medium text-surface">{{ settings.notifications }}</span>
          <AppButton
            v-if="toast.history.value.length > 0"
            size="sm"
            variant="ghost"
            color="neutral"
            data-test-id="notification-clear"
            @click="toast.clearHistory()"
          >
            {{ messages.notificationsClear }}
          </AppButton>
        </div>
        <p
          v-if="toast.history.value.length === 0"
          class="px-2 pt-4 pb-5 text-center text-xs text-muted"
          data-test-id="notification-empty"
        >
          {{ messages.notificationsEmpty }}
        </p>
        <ul v-else class="flex max-h-[min(28rem,70vh)] flex-col gap-1 overflow-y-auto">
          <li
            v-for="entry in toast.history.value"
            :key="entry.id"
            data-slot="notification-entry"
            :data-unread="!entry.read || undefined"
            class="flex gap-2 rounded-lg px-2 py-2 text-xs data-[unread]:bg-hover/60"
          >
            <icon-hugeicons-triangle-alert
              v-if="entry.variant !== 'default'"
              :class="[
                'mt-0.5 size-3 shrink-0',
                entry.variant === 'error' ? 'text-red-400' : 'text-warning-text'
              ]"
              aria-hidden="true"
            />
            <icon-hugeicons-sparkles
              v-else-if="entry.actions.length > 0"
              class="mt-0.5 size-3 shrink-0 text-accent"
              aria-hidden="true"
            />
            <icon-hugeicons-check
              v-else
              class="mt-0.5 size-3 shrink-0 text-accent"
              aria-hidden="true"
            />
            <div class="flex min-w-0 flex-1 flex-col gap-1.5">
              <div class="flex items-baseline gap-2">
                <p class="min-w-0 flex-1 leading-relaxed text-surface">
                  <span v-if="entry.heading" class="block font-medium">{{ entry.heading }}</span>
                  <span :class="entry.heading ? 'text-muted' : undefined">{{ entry.message }}</span>
                </p>
                <time class="shrink-0 text-[11px] text-muted tabular-nums">{{ time(entry) }}</time>
              </div>
              <div v-if="entry.actions.length > 0" class="flex flex-wrap gap-1.5">
                <AppButton
                  v-for="action in entry.actions"
                  :key="action.label"
                  size="sm"
                  color="primary"
                  variant="solid"
                  @click="run(entry, action)"
                >
                  {{ action.label }}
                </AppButton>
              </div>
            </div>
          </li>
        </ul>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
