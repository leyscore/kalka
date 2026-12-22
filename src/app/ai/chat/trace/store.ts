import { openChatDatabase } from '@/app/ai/chat/history/database'
import type { TraceStore } from '@/app/ai/chat/trace/types'

/** Run traces live in the chat database, beside the conversations they belong to. */
export function createTraceStore(): TraceStore {
  const database = openChatDatabase()
  return {
    async putRun(run) {
      await database.change(['deleted', 'runs'], async (transaction) => {
        // A run still streaming when its conversation is deleted must not outlive it.
        const deleted = await transaction.objectStore('deleted').get(run.conversationId)
        if (!deleted) await transaction.objectStore('runs').put(run)
      })
    },
    async listRuns(conversationId) {
      const opened = await database.open()
      const runs = await opened.getAllFromIndex('runs', 'conversation', conversationId)
      return runs.toSorted((left, right) => left.startedAt.localeCompare(right.startedAt))
    },
    async putAsset(hash, asset) {
      await (await database.open()).put('traceAssets', asset, hash)
    },
    async getAsset(hash) {
      return (await database.open()).get('traceAssets', hash)
    }
  }
}
