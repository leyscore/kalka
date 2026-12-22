import { reactive, readonly } from 'vue'

import { aiModelSettings } from '@/app/ai/models/store'
import { aiHidden, appPreferences, updateAISetupState } from '@/app/settings/preferences/store'

import { isUnconfiguredModelSettings } from './apply'

/**
 * How setup opens: `connect` goes straight to one agent or one key, `guided` asks its questions
 * for several models, and `welcome` says what Kalka is before them.
 */
export type AISetupEntry = 'connect' | 'welcome' | 'guided'

const dialog = reactive({ open: false, entry: 'guided' as AISetupEntry })
/** The app's one setup dialog. How it opened outlasts it, for its content to leave unchanged. */
export const aiSetupDialog = readonly(dialog)

export function openAISetup(entry: AISetupEntry = 'guided'): void {
  Object.assign(dialog, { open: true, entry })
}

/** However it is closed, setup has been seen, and the welcome will not come back. */
export function closeAISetup(): void {
  dialog.open = false
  updateAISetupState('done')
}

/** On a first launch, welcomes whoever has no AI set up and wants one. */
export function offerAISetupOnFirstRun(): void {
  if (aiHidden.value || appPreferences.value.onboarding.aiSetup === 'done') return
  if (isUnconfiguredModelSettings(aiModelSettings.value)) openAISetup('welcome')
  else updateAISetupState('done')
}
