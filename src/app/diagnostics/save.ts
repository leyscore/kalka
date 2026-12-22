import { deliverFile } from '@/app/document/export/deliver'

import { diagnosticsEnvironment } from './environment'
import { diagnostics } from './recorder'

/** Saves the diagnostics report Copy diagnostics copies; `false` means the person cancelled. */
export async function saveDiagnosticsReport(): Promise<boolean> {
  return deliverFile({
    name: 'Kalka diagnostics.json',
    type: { label: 'JSON', extension: 'json', mime: 'application/json' },
    content: await diagnostics.export(diagnosticsEnvironment())
  })
}
