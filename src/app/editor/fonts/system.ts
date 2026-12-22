import { once } from 'es-toolkit/function'

import { UnsupportedFontFormatError } from '@kalka/core/text'

import { errorFacts } from '@/app/runtime/error'

/** A family installed on this computer, as the desktop app lists it. */
export interface SystemFont {
  family: string
  styles: string[]
}

async function invoke<Result>(command: string, args?: Record<string, unknown>): Promise<Result> {
  const tauri = await import('@tauri-apps/api/core')
  return tauri.invoke<Result>(command, args)
}

/** The fonts of this computer, listed once for as long as the app runs. */
export const systemFonts = once(() =>
  invoke<SystemFont[]>('list_system_fonts').catch((): SystemFont[] => [])
)

/** Lets the page draw the fonts of this computer by their family's name. */
export async function declareSystemFonts(): Promise<void> {
  const fonts = await systemFonts()
  if (!('document' in globalThis)) return
  for (const { family } of fonts) {
    document.fonts.add(new FontFace(family, `local("${family}")`))
  }
}

/** The file of a font of this computer, or null for one it does not have. */
export async function loadSystemFont(family: string, style: string): Promise<ArrayBuffer | null> {
  try {
    const data = await invoke<ArrayBuffer>('load_system_font', { family, style })
    return data.byteLength > 0 ? data : null
  } catch (error) {
    if (errorFacts(error).code === 'unsupported-format')
      throw new UnsupportedFontFormatError(family, style)
    return null
  }
}
