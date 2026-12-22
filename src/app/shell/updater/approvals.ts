import * as v from 'valibot'

import { exitApproval } from '@/app/document/close/exit'
import { useSubscriptions } from '@/app/runtime/listen'
import { isTauri } from '@/app/tauri/env'

import { RESTART_REPLY_EVENT, RESTART_REQUEST_EVENT, RestartRequest } from './restart'
import { UPDATER_WINDOW_LABEL } from './window'

/** Whether the documents may close; a prompt that fails keeps them. */
async function mayClose(): Promise<boolean> {
  try {
    return await exitApproval.confirm()
  } catch (error) {
    console.error('[Updater] Could not ask about unsaved documents', error)
    return false
  }
}

/** Always replies, with a refusal if asking fails; the updater has no timeout. */
async function answerRequest(payload: unknown): Promise<void> {
  const request = v.safeParse(RestartRequest, payload)
  if (!request.success) return
  const approved = await mayClose()
  const { emitTo } = await import('@tauri-apps/api/event')
  await emitTo(UPDATER_WINDOW_LABEL, RESTART_REPLY_EVENT, { id: request.output.id, approved })
}

/** Belongs in every editor window, as each one holds documents that may be unsaved. */
export function useRestartApprovals(): void {
  if (!isTauri()) return
  const keep = useSubscriptions()
  void keep(async () => {
    const { listen } = await import('@tauri-apps/api/event')
    return listen<unknown>(RESTART_REQUEST_EVENT, ({ payload }) => void answerRequest(payload))
  })
}
