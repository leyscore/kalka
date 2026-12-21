import { onMounted } from 'vue'

import { mcpRootDirectory } from '@/app/automation/mcp/preferences'
import {
  ensureMCPRuntime,
  refreshMCPRuntime,
  restartMCPRuntime
} from '@/app/automation/mcp/runtime'
import { isTauri } from '@/app/tauri/env'

/** The local server as Settings shows it, with the folder it may read and write in. */
export function useMCPSettings() {
  // It normally waits for the app to settle; someone looking at its status wants it now.
  onMounted(async () => {
    await ensureMCPRuntime()
    await refreshMCPRuntime()
  })

  return {
    restart(): void {
      void restartMCPRuntime()
    },
    async chooseRootDirectory(): Promise<void> {
      if (!isTauri()) return
      const dialog = await import('@tauri-apps/plugin-dialog')
      const chosen = await dialog.open({ directory: true, multiple: false })
      if (typeof chosen === 'string') mcpRootDirectory.value = chosen
    }
  }
}
