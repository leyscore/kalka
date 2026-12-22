import { computed, type WritableComputedRef } from 'vue'

import { resolveAgentStepLimit } from '@/app/ai/chat/step-limit'
import { appPreferences, editPreferences } from '@/app/settings/preferences/store'

type ChatPreferences = typeof appPreferences.value.chat

/** One of the chat's preferences, read and saved through `resolve`, which keeps it in range. */
function chatPreference<Key extends keyof ChatPreferences>(
  key: Key,
  resolve: (value: ChatPreferences[Key]) => ChatPreferences[Key] = (value) => value
): WritableComputedRef<ChatPreferences[Key]> {
  return computed({
    get: () => resolve(appPreferences.value.chat[key]),
    set: (value) =>
      editPreferences((draft) => {
        draft.chat[key] = resolve(value)
      })
  })
}

export const agentAccess = chatPreference('access')
export const webAccess = chatPreference('web')
export const agentOwnSkills = chatPreference('agentOwnSkills')
export const agentsAtOnce = chatPreference('agentsAtOnce')
export const firstLibrary = chatPreference('firstLibrary')
export const maxAgentSteps = chatPreference('maxAgentSteps', resolveAgentStepLimit)
export const reasoningDisplay = chatPreference('reasoningDisplay')
export const changePreviewSize = chatPreference('changePreviewSize')
