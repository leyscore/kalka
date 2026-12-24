import { reportBootFailure, runSupportGate } from '@/app/shell/support/gate'
import { migrateLegacyNames } from '@/app/storage/legacy-names'

/**
 * Starts the app, or says why it cannot. Browsers too old for the app run this module too, so it
 * imports nothing of the app before the support check (see src/app/shell/support/).
 */
async function start(): Promise<void> {
  performance.mark('kalka:main')
  const supported = await runSupportGate()
  if (supported) await load().catch(reportBootFailure)
}

async function load(): Promise<void> {
  // Settings and data saved under the app's previous name move before the app reads them.
  await migrateLegacyNames()
  const app = await import('./boot')
  performance.mark('kalka:boot-loaded')
  await app.boot()
}

void start()
