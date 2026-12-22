import { until } from '@vueuse/core'
import { ref } from 'vue'

import { offerAISetupOnFirstRun, openAISetup } from '@/app/ai/models/settings/onboarding/dialog'
import { openSettings, settingsOpen } from '@/app/settings/open'
import { appPreferences, updateOnboarding } from '@/app/settings/preferences/store'
import { holdBootSplash } from '@/app/shell/support/splash'
import { IS_TAURI } from '@/constants'

/**
 * The welcome, at `/welcome`: the name, a few optional questions about the person and how they
 * found Kalka, their AI, where it looks for references, their voice on the desktop app, then a last screen to start. Connecting
 * an agent over MCP is a screen reached from the AI step.
 */
const ALL_STEPS = ['start', 'about', 'source', 'ai', 'ideas', 'voice', 'ready'] as const
export type WelcomeStep = (typeof ALL_STEPS)[number] | 'claude'
/** In the browser the chat dictates with its own model, so there is no voice to set up. */
export const WELCOME_STEPS: readonly WelcomeStep[] = IS_TAURI
  ? ALL_STEPS
  : ALL_STEPS.filter((step) => step !== 'voice')
/** The steps that ask something, which the progress counts; the last screen is not one. */
export const WELCOME_QUESTIONS = WELCOME_STEPS.length - 1

export const welcomeOpen = ref(false)
export const welcomeStep = ref<WelcomeStep>('start')
/**
 * Whether the welcome's guide has loaded. Until it has, the shell covers the editor in the intro's
 * night, so a fresh install never sees an empty editor flash before the mark assembles.
 */
export const welcomeMounted = ref(false)

/** The longest the boot splash waits for the welcome to load, at launch. */
const WELCOME_SPLASH_HOLD_MS = 8000

export function openWelcome(step: WelcomeStep = 'start'): void {
  welcomeStep.value = step
  welcomeOpen.value = true
  // At launch the boot splash's filling K stays until the welcome can open its intro.
  if (!welcomeMounted.value)
    holdBootSplash(until(welcomeMounted).toBe(true), document, WELCOME_SPLASH_HOLD_MS)
}

const ORDER: readonly WelcomeStep[] = WELCOME_STEPS

/** Where `step` sits in the welcome's order; -1 for the MCP screen, which is outside it. */
export function welcomeStepIndex(step: WelcomeStep): number {
  return ORDER.indexOf(step)
}

/** The step after `step` in the welcome's order, or null after the last one. */
export function nextWelcomeStep(step: WelcomeStep): WelcomeStep | null {
  const index = welcomeStepIndex(step)
  return index === -1 ? null : (ORDER[index + 1] ?? null)
}

export function previousWelcomeStep(step: WelcomeStep): WelcomeStep | null {
  if (step === 'claude') return 'ai'
  const index = welcomeStepIndex(step)
  return index > 0 ? (ORDER[index - 1] ?? null) : null
}

/**
 * Leaving the welcome in any way counts as done. It offers to connect an agent, so the separate
 * offer to set up the AI chat is not made on top of it.
 */
export function closeWelcome(): void {
  welcomeOpen.value = false
  updateOnboarding({ welcome: 'done', aiSetup: 'done' })
}

/**
 * Hides the welcome without counting it as done, as when a link opens Settings over it: it comes
 * back on the next launch.
 */
export function setWelcomeAside(): void {
  welcomeOpen.value = false
}

/** Opens the short setup that connects an agent or a provider's key, over the welcome. */
export function connectAgentFromWelcome(): void {
  openAISetup('connect')
}

/** Opens dictation's settings in the welcome's place, then comes back to the voice step. */
export function chooseVoiceFromWelcome(): void {
  openSettings('dictation')
  void until(settingsOpen)
    .toBe(false)
    .then(() => openWelcome('voice'))
}

/** A fresh install sees the welcome; someone who already went through it may still get the AI offer. */
export function offerWelcomeOnFirstRun(): void {
  if (appPreferences.value.onboarding.welcome === 'pending') {
    openWelcome()
    return
  }
  offerAISetupOnFirstRun()
}
