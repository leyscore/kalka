import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import { currentPermission } from '@/app/ai/acp/permission'

/** The tool call an agent waits to run: what it is, what with, and the answers it accepts. */
export function usePermissionRequest() {
  const t = useAIMessages()
  const request = computed(() => currentPermission.value?.request)
  const tool = computed(() => request.value?.toolCall.title ?? t.value.unknownTool)
  const answers = computed(() => {
    const offered = request.value?.options ?? []
    return {
      allow: offered.filter(({ kind }) => kind.startsWith('allow')),
      reject: offered.filter(({ kind }) => kind.startsWith('reject'))
    }
  })
  /** What the tool would run with; an input that cannot be written as JSON shows as text. */
  const input = computed(() => {
    const raw = request.value?.toolCall.rawInput
    if (!raw) return ''
    try {
      return JSON.stringify(raw, null, 2)
    } catch {
      return String(raw)
    }
  })
  return { request, tool, answers, input }
}
