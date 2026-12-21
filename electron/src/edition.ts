import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * Which app this build is. Kalka Experimental is the `next` branch packaged beside Kalka
 * (`experimental.config.cjs`, which writes `kalkaEdition` into the packaged `package.json`): its
 * own name, bundle id, icon and `userData`, no update feed, and it leaves `kalka://` links, file
 * types and MCP client entries to Kalka. `KALKA_EDITION=experimental` does the same for a
 * development run.
 */
export type Edition = 'stable' | 'experimental'

function readEdition(): Edition {
  if (process.env.KALKA_EDITION === 'experimental') return 'experimental'
  // The bundled main process is `dist/main.js`; the package's manifest sits one folder up.
  const file = fileURLToPath(new URL('../package.json', import.meta.url))
  if (!existsSync(file)) return 'stable'
  const manifest: unknown = JSON.parse(readFileSync(file, 'utf8'))
  const experimental =
    typeof manifest === 'object' &&
    manifest !== null &&
    'kalkaEdition' in manifest &&
    manifest.kalkaEdition === 'experimental'
  return experimental ? 'experimental' : 'stable'
}

export const EDITION: Edition = readEdition()
export const EXPERIMENTAL = EDITION === 'experimental'
/** The app's name: the menu bar, window titles and the `userData` folder all follow it. */
export const APP_NAME = EXPERIMENTAL ? 'Kalka Experimental' : 'Kalka'
