import { computed } from 'vue'

import { useAIMessages } from '@kalka/vue'

import type { AIModelRole } from '@/app/ai/models/types'

/** What each task of the AI is called and what it covers, in Settings and in the guided setup. */
export function useModelRoleLabels() {
  const ai = useAIMessages()
  const words = computed((): Record<AIModelRole, { label: string; description: string }> => {
    const say = ai.value
    return {
      design: { label: say.modelRoleDesign, description: say.modelRoleDesignDescription },
      team: { label: say.modelRoleTeam, description: say.modelRoleTeamDescription },
      review: { label: say.modelRoleReview, description: say.modelRoleReviewDescription },
      fast: { label: say.modelRoleFast, description: say.modelRoleFastDescription },
      vision: { label: say.modelRoleVision, description: say.modelRoleVisionDescription }
    }
  })
  return (role: AIModelRole) => words.value[role]
}
