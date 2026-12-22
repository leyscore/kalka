import { AgentExitedError } from '@/app/ai/agents/exited'
import { spawnRawProcess } from '@/app/tauri/process'

interface ACPProcessOptions {
  command: string
  args: string[]
  env?: Record<string, string>
  /** Names the agent in the app's log. */
  logId: string
  /** The app is stopping the agent itself, so its exit is no failure. */
  destroying: () => boolean
  onUnexpectedClose: () => void
}

/** Starts an agent and exposes its standard streams the way the ACP connection reads them. */
export async function spawnACPProcess(options: ACPProcessOptions) {
  let controller: ReadableStreamDefaultController<Uint8Array> | undefined
  let failure: Error | undefined
  const output = new ReadableStream<Uint8Array>({
    start(opened) {
      controller = opened
    },
    // Runs once everything already received was read, so a crash never hides the last output.
    pull(emptied) {
      if (failure) emptied.error(failure)
    }
  })

  const child = await spawnRawProcess({
    command: options.command,
    args: options.args,
    env: options.env ?? {},
    onOutput: (chunk) => controller?.enqueue(chunk),
    onLog: (text) => console.error(`[ACP ${options.logId}]`, text),
    onClose() {
      const source = controller
      controller = undefined
      if (options.destroying()) {
        source?.close()
        return
      }
      failure = new AgentExitedError()
      if (source?.desiredSize) source.error(failure)
      options.onUnexpectedClose()
    }
  })

  const input = new WritableStream<Uint8Array>({
    write: (chunk) => child.write(Array.from(chunk))
  })
  return { child, input, output }
}
