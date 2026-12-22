import { computed, ref } from 'vue'

import type { NotificationEntry, Toast } from './types'

const CAPACITY = 50

/** The bell's notifications, newest first. */
export const history = ref<NotificationEntry[]>([])

export const unread = computed(() => history.value.filter(({ read }) => !read).length)

/** Puts a notification at the top of the bell, unread; one already there moves up. */
export function remember({ id, heading, message, variant, actions }: Toast) {
  const others = history.value.filter((entry) => entry.id !== id)
  const entry: NotificationEntry = {
    id,
    heading,
    message,
    variant,
    actions: actions.filter(({ primary }) => primary),
    time: Date.now(),
    read: false
  }
  history.value = [entry, ...others].slice(0, CAPACITY)
}

/** An action taken is not offered again. */
export function settle(id: number) {
  for (const entry of history.value) if (entry.id === id) entry.actions = []
}

export function dropFromHistory(id: number) {
  history.value = history.value.filter((entry) => entry.id !== id)
}

export function markAllRead() {
  for (const entry of history.value) entry.read = true
}

export function clearHistory() {
  history.value = []
}
