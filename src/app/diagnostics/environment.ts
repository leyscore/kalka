import { IS_TAURI } from '@/constants'

/** What a copied report needs to reproduce a problem: which build, shell, and browser. */
export function diagnosticsEnvironment() {
  const { userAgent = null, language = null } = globalThis.navigator ?? {}
  return {
    app: typeof __KALKA_APP_VERSION__ === 'string' ? __KALKA_APP_VERSION__ : 'unknown',
    shell: IS_TAURI ? 'desktop' : 'browser',
    language,
    userAgent,
    exportedAt: new Date().toISOString()
  }
}
