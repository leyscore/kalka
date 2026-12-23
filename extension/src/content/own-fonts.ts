// The app's typefaces, for the inspector alone. They are added to the page under names no site
// uses, since a shadow root cannot have fonts of its own, and leave with the inspector. `inspector.css` names them too.
import { toUint8Array } from 'js-base64'

const SANS = 'Kalka Snapshot Sans'
const MONO = 'Kalka Snapshot Mono'

/** The extension's font files, in Base64. */
export interface OwnFonts {
  sans: string
  mono: string
}

/** Adds the typefaces and returns what takes them away. */
export function addOwnFonts({ sans, mono }: OwnFonts): () => void {
  const faces = [
    { family: SANS, data: sans },
    { family: MONO, data: mono }
  ].map(({ family, data }) => {
    // From bytes rather than an address, which the page's own policy could refuse.
    const bytes = new Uint8Array(toUint8Array(data))
    return new FontFace(family, bytes, { weight: '100 900' })
  })
  for (const face of faces) document.fonts.add(face)
  return () => {
    for (const face of faces) document.fonts.delete(face)
  }
}
