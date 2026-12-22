import { IS_TAURI } from '@/constants'

/** Goes at the top of a copied report. */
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
