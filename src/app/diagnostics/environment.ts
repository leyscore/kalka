import { IS_TAURI } from '@/constants'

/** Goes at the top of a copied report. */
export function diagnosticsEnvironment() {
  return {
    app: typeof __KALKA_APP_VERSION__ === 'string' ? __KALKA_APP_VERSION__ : 'unknown',
    shell: IS_TAURI ? 'desktop' : 'browser',
    userAgent: typeof navigator === 'undefined' ? null : navigator.userAgent,
    language: typeof navigator === 'undefined' ? null : navigator.language,
    exportedAt: new Date().toISOString()
  }
}
