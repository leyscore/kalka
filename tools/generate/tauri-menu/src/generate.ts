import { mkdir } from 'node:fs/promises'
import { dirname } from 'node:path'

import { MENU_ARTIFACTS } from './menu'

/** Writes the menus the native side reads, from the schema the app's own menu uses. */
for (const [path, render] of Object.entries(MENU_ARTIFACTS)) {
  await mkdir(dirname(path), { recursive: true })
  await Bun.write(path, render())
}
