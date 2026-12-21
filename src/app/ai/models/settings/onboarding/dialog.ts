import { ref } from 'vue'

import { aiModelSettings } from '@/app/ai/models/store'
import { aiHidden, appPreferences, updateAISetupState } from '@/app/settings/preferences/store'

import { isUnconfiguredModelSettings } from './apply'

/**
 * How setup opens: `connect` goes straight to one agent or one key, `guided` asks its questions
 * for several models, and `welcome` says what Kalka is before them.
 */
export type AISetupEntry = 'connect' | 'welcome' | 'guided'

export const aiSetupDialogOpen = ref(false)
export const aiSetupEntry = ref<AISetupEntry>('guided')

export function openAISetup(entry: AISetupEntry = 'guided'): void {
  aiSetupEntry.value = entry
  aiSetupDialogOpen.value = true
}

/** However it is closed, setup has been seen, and the welcome will not come back. */
export function closeAISetup(): void {
  aiSetupDialogOpen.value = false
  updateAISetupState('done')
}

/** On a first launch, welcomes whoever has no AI set up and wants one. */
export function offerAISetupOnFirstRun(): void {
  if (aiHidden.value || appPreferences.value.onboarding.aiSetup === 'done') return
  if (isUnconfiguredModelSettings(aiModelSettings.value)) openAISetup('welcome')
  else updateAISetupState('done')
}
