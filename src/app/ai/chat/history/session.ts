import { watchThrottled } from '@vueuse/core'
import { effectScope, watch, type EffectScope } from 'vue'

import type { HistoryChat } from '@/app/ai/chat/history/types'
import { toolChangesVersion } from '@/app/ai/tools/changes/store'

/** While a reply streams, the conversation is saved at most this often. */
const SAVE_INTERVAL_MS = 500

function replying(chat: HistoryChat | null): boolean {
  return chat?.status === 'submitted' || chat?.status === 'streaming'
}

/** The running chat of the open conversation: saved as it changes, and let go once it is safe. */
export function createHistorySession({
  save,
  release
}: {
  save: () => Promise<void>
  release: () => Promise<void>
}) {
  let chat: HistoryChat | null = null
  let interrupted = false
  let watching: EffectScope | null = null

  function follow(live: HistoryChat): void {
    const scope = effectScope(true)
    watching = scope
    // A throttled watcher can fire once more after it stopped, when its conversation is gone.
    const saveLive = () => {
      if (scope.active) void save().catch(() => undefined)
    }
    const throttled = { throttle: SAVE_INTERVAL_MS, trailing: true }
    scope.run(() => {
      watchThrottled(() => live.messages, saveLive, { deep: true, ...throttled })
      // A call's before and after pictures arrive once its message has settled.
      watchThrottled(toolChangesVersion, saveLive, throttled)
      watch(
        () => live.status,
        (status) => {
          if (status === 'submitted') interrupted = false
          saveLive()
        }
      )
    })
  }

  return {
    get chat() {
      return chat
    },
    /** Whether the conversation's last reply was cut off, or would be if it ended now. */
    get interrupted() {
      return interrupted || replying(chat)
    },
    restoreInterrupted(value: boolean) {
      interrupted = value
    },
    attach(next: HistoryChat): void {
      if (chat === next) return
      watching?.stop()
      chat = next
      follow(next)
    },
    /** Stops the chat, saves it and lets it go. When the save fails, it stays attached. */
    async detach(): Promise<void> {
      interrupted ||= replying(chat)
      await chat?.stop()
      await save()
      watching?.stop()
      watching = null
      await release()
      chat = null
    }
  }
}
