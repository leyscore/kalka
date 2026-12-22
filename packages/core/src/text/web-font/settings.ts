/**
 * The font services Kalka can download from, in the order they are asked. `isOn` until someone
 * changes it.
 */
export const WEB_FONT_PROVIDERS = [
  { id: 'google', name: 'Google Fonts', isOn: true },
  { id: 'fontsource', name: 'Fontsource', isOn: true },
  { id: 'bunny', name: 'Bunny Fonts', isOn: false },
  { id: 'fontshare', name: 'Fontshare', isOn: false }
] as const

export type WebFontProviderId = (typeof WEB_FONT_PROVIDERS)[number]['id']

/** Which services may be asked; one it does not name may not. */
export type WebFontProviderSettings = Partial<Record<WebFontProviderId, boolean>>

export const WEB_FONT_PROVIDER_IDS = WEB_FONT_PROVIDERS.map(({ id }) => id)

/** The services on until someone changes them. */
export function defaultWebFontProviders(): Record<WebFontProviderId, boolean> {
  const settings = WEB_FONT_PROVIDERS.map(({ id, isOn }) => [id, isOn])
  return Object.fromEntries(settings) as Record<WebFontProviderId, boolean>
}
