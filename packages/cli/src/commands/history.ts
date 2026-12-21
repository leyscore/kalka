import { appCommand } from '#cli/app/command'
import { appTargetOptions, targetOf } from '#cli/app/target'
import { ok } from '#cli/format'

interface HistoryStep {
  applied: boolean
  label: string | null
}

const historyCommand = (rpc: 'undo' | 'redo', verb: string, past: string) =>
  appCommand({
    description: `${verb} the last change made through automation in a document open in the running app`,
    options: appTargetOptions,
    rpc,
    request: targetOf,
    done: (result) => {
      const { applied, label } = result as HistoryStep
      if (!applied) return `Nothing to ${rpc}`
      return ok(label ? `${past}: ${label}` : past)
    }
  })

export const undo = historyCommand('undo', 'Undo', 'Undid')
export const redo = historyCommand('redo', 'Redo', 'Redid')
