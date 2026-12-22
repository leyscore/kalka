import { promiseTimeout } from '@vueuse/core'

import { decodeTauriStderr } from '@/app/shell/ui'
import { resolvePlatformCommand } from '@/app/tauri/command'

const EXECUTABLE = 'kalka-mcp-http'
/** How much of what the server prints is kept to explain a failure. */
const KEPT_OUTPUT = 8_192

/** The MCP server as the desktop app runs it. */
export interface ServerProcess {
  /** What it printed on its error stream so far. */
  output: () => string
  /** Settles once it has ended. */
  ended: Promise<{ code: number | null; signal: number | null }>
  end: () => Promise<void>
}

/** Starts the installed server with these variables; throws when the system refuses to. */
export async function runServer(env: Record<string, string>): Promise<ServerProcess> {
  const { Command } = await import('@tauri-apps/plugin-shell')
  const { command, args } = resolvePlatformCommand(EXECUTABLE)
  const server = Command.create(command, args, { env })
  let printed = ''
  server.stderr.on('data', (raw: Parameters<typeof decodeTauriStderr>[0]) => {
    if (printed.length < KEPT_OUTPUT)
      printed = (printed + decodeTauriStderr(raw)).slice(0, KEPT_OUTPUT)
  })
  const ended: ServerProcess['ended'] = new Promise((resolve) => {
    server.on('close', resolve)
  })
  const child = await server.spawn()
  return { output: () => printed.trim(), ended, end: () => child.kill() }
}

/** How the server ended, if it does so within `ms`. */
export const endsWithin = ({ ended }: ServerProcess, ms: number) =>
  Promise.race([ended, promiseTimeout(ms).then(() => null)])
