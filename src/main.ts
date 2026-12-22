import { reportBootFailure, runSupportGate } from '@/app/shell/support/gate'
import { migrateLegacyNames } from '@/app/storage/legacy-names'

// Imports nothing of the app: this file also runs in browsers too old for it, to show the page from
// `src/app/shell/support/`. The app is loaded after the check.
async function start(): Promise<void> {
  performance.mark('kalka:main')
  if (!(await runSupportGate())) return
  try {
    // Settings and data saved under the app's previous name move before the app reads them.
    await migrateLegacyNames()
    const { boot } = await import('./boot')
    performance.mark('kalka:boot-loaded')
    await boot()
  } catch (error) {
    await reportBootFailure(error)
  }
}

void start()
