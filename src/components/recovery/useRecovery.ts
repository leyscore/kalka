import { onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'

import { useRecoveryMessages } from '@kalka/vue'

import { IS_DEMO_SITE } from '@/app/demo/site'
import type { RecoverySnapshot, RecoverySnapshotMeta } from '@/app/document/recovery'
import { recoveryEnabled } from '@/app/document/recovery/preferences'
import { useNotificationMessages } from '@/app/i18n/notifications'
import { toast } from '@/app/shell/ui'
import {
  discardRecoverySnapshot,
  keepRecoverySnapshot,
  listRecoverySnapshots,
  restoreRecoverySnapshot
} from '@/app/tabs'

/** A document that recovery kept, as the dialog lists it. */
export interface KeptDocument extends RecoverySnapshotMeta {
  /**
   * What a discarded one held, while the dialog is open: a slip beside Restore would otherwise
   * lose a whole document.
   */
  discarded?: RecoverySnapshot
}

/** The work the last session left unsaved, offered once as the app opens on Home. */
export function useRecovery() {
  const recovery = useRecoveryMessages()
  const notifications = useNotificationMessages()
  const route = useRoute()

  const kept = ref<KeptDocument[]>([])
  const open = ref(false)
  const busy = ref(false)

  onMounted(async () => {
    const isOffered = recoveryEnabled.value && route.path === '/' && !IS_DEMO_SITE
    if (!isOffered) return
    try {
      kept.value = await listRecoverySnapshots()
    } catch (error) {
      console.warn('[Recovery] Failed to list snapshots:', error)
    }
    open.value = kept.value.length > 0
  })

  /** Keeps the dialog's buttons from a second click while one is at work. */
  function whileBusy(work: (document: KeptDocument) => Promise<void>) {
    return async (document: KeptDocument) => {
      busy.value = true
      try {
        await work(document)
      } finally {
        busy.value = false
      }
    }
  }

  function forget({ id }: KeptDocument) {
    kept.value = kept.value.filter((document) => document.id !== id)
  }

  const restore = whileBusy(async (document) => {
    try {
      await restoreRecoverySnapshot(document.id)
    } catch (failure) {
      const error = failure instanceof Error ? failure.message : recovery.value.restoreFailed
      toast.error(notifications.value.operationFailed({ error }))
      return
    }
    forget(document)
    // Nothing is left to decide once all the others were discarded.
    if (kept.value.every(({ discarded }) => discarded)) open.value = false
  })

  const discard = whileBusy(async (document) => {
    const held = await discardRecoverySnapshot(document.id)
    if (held) document.discarded = held
    else forget(document)
  })

  const undoDiscard = whileBusy(async (document) => {
    if (!document.discarded) return
    await keepRecoverySnapshot(document.discarded)
    document.discarded = undefined
  })

  return { kept, open, busy, restore, discard, undoDiscard }
}
