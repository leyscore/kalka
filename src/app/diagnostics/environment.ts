import { IS_TAURI } from '@/constants'

/** What a copied report needs to reproduce a problem: which build, shell, and browser. */
export function diagnosticsEnvironment() {
  const browser = typeof navigator === 'undefined' ? null : navigator
  return {
    app: typeof __KALKA_APP_VERSION__ === 'string' ? __KALKA_APP_VERSION__ : 'unknown',
    shell: IS_TAURI ? 'desktop' : 'browser',
    language: browser?.language ?? null,
    userAgent: browser?.userAgent ?? null,
    exportedAt: new Date().toISOString()
  }
}
