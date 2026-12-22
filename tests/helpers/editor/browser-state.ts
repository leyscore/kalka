import type { PlaywrightTestOptions } from '@playwright/test'

/** What the app keeps in the browser under each of its names, before it is turned into text. */
export type StoredState = Record<string, unknown>

/** The name the app keeps its preferences under. */
export const PREFERENCES = 'kalka:preferences:v1'

/** Preferences of someone who has seen the welcome and the tour. */
export const PAST_THE_WELCOME = { version: 1, onboarding: { welcome: 'done', tour: 'done' } }

/**
 * A `storageState` for `test.use`: a browser that already holds this, and nothing else, when the
 * app opens for the first time.
 */
export function browserHolding(stored: StoredState) {
  return async (
    { baseURL }: { baseURL?: string },
    use: (state: BrowserState) => Promise<void>
  ): Promise<void> => {
    if (!baseURL) throw new Error('Browser tests need a baseURL')
    const kept = Object.entries(stored).map(([name, value]) => ({
      name,
      value: JSON.stringify(value)
    }))
    const { origin } = new URL(baseURL)
    await use({ cookies: [], origins: [{ origin, localStorage: kept }] })
  }
}

type BrowserState = Exclude<PlaywrightTestOptions['storageState'], string | undefined>
