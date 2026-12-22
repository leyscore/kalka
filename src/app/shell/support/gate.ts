import { IS_TAURI } from '@kalka/core/constants'

import { missingSupportSentinels } from './baseline'
import { describeEnvironment, type DesktopFacts, type SupportEnvironment } from './detect'
import { bootFailureNotice, unsupportedNotice, type SupportNotice } from './guidance'
import { renderSupportNotice } from './render'

async function readDesktopFacts(): Promise<DesktopFacts> {
  const { platform, version } = await import('@tauri-apps/plugin-os')
  const { invoke } = await import('@tauri-apps/api/core')
  const webviewVersion = await invoke<string | null>('webview_version').catch(() => null)
  return {
    platform: platform(),
    osVersion: version(),
    webviewVersion: webviewVersion ?? undefined
  }
}

/** The notice still helps without what only the desktop app knows: the user agent stands in. */
function withoutDesktopFacts(error: unknown): DesktopFacts {
  console.warn('[support] desktop facts unavailable', error)
  return { platform: 'unknown' }
}

/** Replaces the page with a notice written for the machine it shows on. */
async function explain(notice: (env: SupportEnvironment) => SupportNotice): Promise<void> {
  const desktop = IS_TAURI ? await readDesktopFacts().catch(withoutDesktopFacts) : undefined
  renderSupportNotice(notice(describeEnvironment(navigator, desktop)))
}

/**
 * Checks the engine against the support baseline before the app bundle loads. Returns `true`
 * when the app may boot; otherwise the page now tells how to update, and the caller must stop.
 */
export async function runSupportGate(): Promise<boolean> {
  const missing = missingSupportSentinels()
  if (missing.length > 0) await explain((env) => unsupportedNotice(env, missing))
  return missing.length === 0
}

/** Replaces a blank window with an explanation after the app failed to load. */
export async function reportBootFailure(error: unknown): Promise<void> {
  console.error('[support] boot failed', error)
  await explain((env) => bootFailureNotice(env, error))
}
