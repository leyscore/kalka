import type { PermissionOption, ToolCallUpdate } from '@agentclientprotocol/sdk'
import { isPlainObject } from 'es-toolkit'
import { computed, type Component } from 'vue'
import IconCommand from '~icons/hugeicons/command-line'
import IconFile from '~icons/hugeicons/file-edit'
import IconWeb from '~icons/hugeicons/internet'
import IconTool from '~icons/hugeicons/square-lock-01'

import { useAIMessages } from '@kalka/vue'

import { currentPermission } from '@/app/ai/acp/permission'

/** The argument of the tool call that says it best, by the names the agents give it. */
function argument({ rawInput }: ToolCallUpdate, names: readonly string[]): string | undefined {
  if (!isPlainObject(rawInput)) return undefined
  for (const name of names) {
    const value = rawInput[name]
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (Array.isArray(value) && value.length > 0) return value.join(' ')
  }
  return undefined
}

/** What a tool call would run with, whole, when no argument sums it up. */
function everything({ rawInput }: ToolCallUpdate): string | undefined {
  if (!isPlainObject(rawInput) || Object.keys(rawInput).length === 0) return undefined
  return JSON.stringify(rawInput, null, 2)
}

/** The tool call an agent waits to run: what it wants, with what, and the answers it accepts. */
export function usePermissionRequest() {
  const t = useAIMessages()
  const request = computed(() => currentPermission.value?.request)

  const question = computed(
    (): { title: string; icon: Component; subject?: string; reason?: string } | null => {
      const call = request.value?.toolCall
      if (!call) return null
      const title = call.title ?? undefined
      const reason = argument(call, ['description', 'justification', 'reason'])
      switch (call.kind) {
        case 'execute':
          return {
            title: t.value.permissionCommand,
            icon: IconCommand,
            subject: argument(call, ['command', 'cmd']) ?? title,
            reason
          }
        case 'fetch':
          return {
            title: t.value.permissionWeb,
            icon: IconWeb,
            subject: argument(call, ['url', 'query']) ?? title,
            reason
          }
        case 'edit':
        case 'delete':
        case 'move':
          return {
            title: t.value.permissionFile,
            icon: IconFile,
            subject: call.locations?.map(({ path }) => path).join('\n') || title,
            reason
          }
        default:
          return {
            title: title ? t.value.permissionTool({ tool: title }) : t.value.permissionUnknown,
            icon: IconTool,
            subject: everything(call),
            reason
          }
      }
    }
  )

  /**
   * The agent's answers, in Kalka's words where one of a kind says it all. An answer that lasts
   * keeps the agent's own words, which say what it covers.
   */
  const answers = computed(() => {
    const offered = request.value?.options ?? []
    const words: Partial<Record<PermissionOption['kind'], string>> = {
      allow_once: t.value.permissionOnce,
      reject_once: t.value.permissionRefuse
    }
    return offered
      .map((option) => {
        const alone = offered.filter(({ kind }) => kind === option.kind).length === 1
        return { ...option, label: (alone && words[option.kind]) || option.name }
      })
      .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))
  })
  return { request, question, answers }
}

/** Once first: the answer that commits to the least. */
const ORDER: readonly PermissionOption['kind'][] = [
  'allow_once',
  'allow_always',
  'reject_once',
  'reject_always'
]
