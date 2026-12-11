import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

import * as v from 'valibot'

const AnswerSchema = v.union([
  v.object({ ready: v.literal(true) }),
  v.object({ id: v.number(), result: v.optional(v.unknown()), error: v.optional(v.string()) })
])

/** A request to the render host, as `electron/src/render-host.ts` reads it, without its id. */
export type HostRequest =
  | {
      type: 'render'
      file: string
      output: string
      width: number
      height: number
      scale: number
      format: 'PNG'
    }
  | {
      type: 'snapshot'
      file: string
      output: string
      width: number
      height: number
      styles: string[]
    }

/** Electron's executable, from the `electron` package of the desktop app. */
function electronExecutable(root: string): string | null {
  const electronPackage = join(root, 'electron', 'node_modules', 'electron')
  try {
    const relative = readFileSync(join(electronPackage, 'path.txt'), 'utf8').trim()
    const path = join(electronPackage, 'dist', relative)
    return existsSync(path) ? path : null
  } catch {
    return null
  }
}

/**
 * The desktop app's render host, an Electron process that shows no window: it draws pages and
 * reads what the browser laid out for them. Requests are answered in the order they are sent.
 */
export class RenderHost {
  private nextId = 1
  private readonly waiting = new Map<
    number,
    (answer: { result?: unknown; error?: string }) => void
  >()

  private constructor(private readonly child: ChildProcessWithoutNullStreams) {}

  /** Starts the host the repository at `root` built; throws where it is not built. */
  static async start(root: string): Promise<RenderHost> {
    const entry = join(root, 'electron', 'dist', 'render-host.js')
    const executable = electronExecutable(root)
    if (!executable || !existsSync(entry)) {
      throw new Error('No render host: run `bun run --cwd electron build:render-host` first.')
    }
    const child = spawn(executable, [entry], { stdio: ['pipe', 'pipe', 'pipe'] })
    const host = new RenderHost(child)
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject)
      child.once('exit', () => reject(new Error('The render host exited before it was ready.')))
      createInterface({ input: child.stdout }).on('line', (line) => {
        const answer = v.safeParse(v.pipe(v.string(), v.parseJson(), AnswerSchema), line)
        if (!answer.success) return
        if ('ready' in answer.output) resolve()
        else host.waiting.get(answer.output.id)?.(answer.output)
      })
    })
    return host
  }

  /** Sends one request; resolves with the host's result, rejects with its error. */
  request(request: HostRequest): Promise<unknown> {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      this.waiting.set(id, (answer) => {
        this.waiting.delete(id)
        if (answer.error === undefined) resolve(answer.result)
        else reject(new Error(answer.error))
      })
      this.child.stdin.write(`${JSON.stringify({ ...request, id })}\n`)
    })
  }

  /** Closes the host's input, which ends it. */
  close(): void {
    this.child.stdin.end()
  }
}
