import { x as spawn } from 'tinyexec'

export interface Output {
  stdout: string
  stderr: string
}

export interface RunOptions {
  cwd: string
  /** Lets the program write to this terminal instead of capturing what it prints. */
  live?: boolean
  /** Kills the program when it runs longer than this. */
  timeoutMs?: number
}

/** Runs the program `argv[0]` with the rest of `argv` as its arguments. */
export type Run = (argv: string[], options: RunOptions) => Promise<Output>

/** A program that failed or was killed for taking too long, with everything it printed. */
export class CommandError extends Error {
  override readonly name = 'CommandError'
  readonly output: Output
  readonly exitCode: number | undefined
  readonly timedOut: boolean

  constructor(
    message: string,
    end: { output: Output; exitCode: number | undefined; timedOut: boolean }
  ) {
    super(message)
    this.output = end.output
    this.exitCode = end.exitCode
    this.timedOut = end.timedOut
  }
}

export const run: Run = async (argv, { cwd, live = false, timeoutMs }) => {
  const [program = '', ...args] = argv
  // tinyexec drops the output of a program that hits its own timeout; aborting keeps it.
  const deadline = new AbortController()
  const timer = timeoutMs === undefined ? undefined : setTimeout(() => deadline.abort(), timeoutMs)
  try {
    const running = spawn(program, args, {
      nodePath: false,
      signal: deadline.signal,
      nodeOptions: {
        cwd,
        killSignal: 'SIGKILL',
        stdio: live ? 'inherit' : ['ignore', 'pipe', 'pipe']
      }
    })
    const { exitCode, stderr, stdout } = await running
    const output = { stdout, stderr }
    const timedOut = deadline.signal.aborted
    if (exitCode === 0 && !timedOut) return output

    const reason = timedOut
      ? `timed out after ${timeoutMs}ms`
      : `exit code ${exitCode ?? running.signalCode ?? 'unknown'}`
    throw new CommandError(`${argv.join(' ')} failed: ${reason}`, { output, exitCode, timedOut })
  } finally {
    clearTimeout(timer)
  }
}
