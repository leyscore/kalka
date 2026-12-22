import { compact } from 'es-toolkit/array'

/**
 * The origins of the desktop app's own pages, in Tauri and in Electron. Browsers set `Origin`
 * themselves and no website can be served from these, so a server started by hand lets them in
 * without setup. Their requests still need the token when the server has one.
 */
export const DESKTOP_APP_ORIGINS = [
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'kalka-app://app'
] as const

/** The origins of a comma-separated list, or `null` when it names none. */
export function parseCORSOrigins(raw: string | undefined | null): string[] | null {
  const origins = compact((raw ?? '').split(',').map((origin) => origin.trim()))
  return origins.length > 0 ? origins : null
}

/** The origins the user lists, or else those of the desktop app. */
export function resolveCORSOrigins(raw: string | undefined): readonly string[] {
  return parseCORSOrigins(raw) ?? DESKTOP_APP_ORIGINS
}
