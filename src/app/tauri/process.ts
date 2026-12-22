import { resolvePlatformCommand } from './command'

/** A running program, written to and stopped through the desktop shell. */
export interface TauriChild {
  write: (data: number[]) => Promise<void>
  kill: () => Promise<void>
}

type RawOutput = Uint8Array | number[]

interface RawProcess {
  command: string
  args?: string[]
  /** Variables the program starts with, on top of the app's own environment. */
  env: Record<string, string>
  onOutput: (chunk: Uint8Array) => void
  /** What the program writes to its error stream: diagnostics, never protocol. */
  onLog: (text: string) => void
  onClose: () => void
}

function bytes(raw: RawOutput): Uint8Array {
  return raw instanceof Uint8Array ? raw : new Uint8Array(raw)
}

/** Starts a program that speaks a protocol over its standard streams, as raw bytes. */
export async function spawnRawProcess(options: RawProcess): Promise<TauriChild> {
  const { Command } = await import('@tauri-apps/plugin-shell')
  const target = resolvePlatformCommand(options.command, options.args)
  const program = Command.create(target.command, target.args, { encoding: 'raw', env: options.env })
  program.stdout.on('data', (raw: RawOutput) => options.onOutput(bytes(raw)))
  program.stderr.on('data', (raw: RawOutput | string) =>
    options.onLog(typeof raw === 'string' ? raw : new TextDecoder().decode(bytes(raw)))
  )
  program.on('close', options.onClose)
  return program.spawn()
}
