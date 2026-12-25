import { spawn, type ChildProcess } from 'node:child_process'
import { access, constants } from 'node:fs/promises'
import { delimiter, dirname, join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { compact } from 'es-toolkit'

import type { HostMessage, HostRequests } from './protocol'

/** What a project writes as it starts, kept to say why it could not. */
const MAX_LOG = 4000

export interface HostProcess {
  ask: <K extends keyof HostRequests>(
    type: K,
    args: HostRequests[K]['args']
  ) => Promise<HostRequests[K]['answer']>
  stop: () => void
}

/** The host's script; a packaged app keeps it where a Node process can read it. */
function hostScript(): string {
  const path = join(dirname(fileURLToPath(import.meta.url)), 'components', 'host.js')
  return path.replace(`app.asar${sep}`, `app.asar.unpacked${sep}`)
}

/** The person's own Node, which their project was installed with, on a search path. */
async function ownNode(path: string): Promise<string | null> {
  const name = process.platform === 'win32' ? 'node.exe' : 'node'
  for (const folder of compact(path.split(delimiter))) {
    const candidate = join(folder, name)
    const found = await access(candidate, constants.X_OK).then(
      () => true,
      () => false
    )
    if (found) return candidate
  }
  return null
}

/**
 * Starts the process that runs a project's components, in the project's folder. A project's tools
 * hold programs built for the Node it was installed with, so that one runs them; Electron stands
 * in for it where there is none.
 */
export async function startHost(
  folder: string,
  environment: NodeJS.ProcessEnv,
  on: { changed: (files: string[]) => void; stopped: () => void }
): Promise<HostProcess> {
  const node = await ownNode(environment.PATH ?? environment.Path ?? '')
  const child: ChildProcess = spawn(node ?? process.execPath, [hostScript()], {
    cwd: folder,
    env: { ...environment, ...(!node && { ELECTRON_RUN_AS_NODE: '1' }) },
    stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    windowsHide: true
  })
  let log = ''
  const keep = (chunk: Buffer) => (log = (log + chunk.toString()).slice(-MAX_LOG))
  child.stdout?.on('data', keep)
  child.stderr?.on('data', keep)

  let asked = 0
  let isOver = false
  const waiting = new Map<
    number,
    { resolve: (answer: unknown) => void; reject: (error: Error) => void }
  >()
  const end = (reason: string) => {
    if (isOver) return
    isOver = true
    for (const { reject } of waiting.values()) reject(new Error(reason))
    waiting.clear()
    on.stopped()
  }
  child.on('error', (error) => end(error.message))
  child.on('exit', () => end(log.trim() || 'The project stopped.'))
  child.on('message', (message: HostMessage) => {
    if ('changed' in message) return on.changed(message.changed)
    const answer = waiting.get(message.id)
    waiting.delete(message.id)
    if ('error' in message) answer?.reject(new Error(message.error))
    else answer?.resolve(message.answer)
  })

  return {
    ask: <K extends keyof HostRequests>(type: K, args: HostRequests[K]['args']) => {
      if (isOver) return Promise.reject(new Error('The project stopped.'))
      const id = ++asked
      return new Promise<HostRequests[K]['answer']>((resolve, reject) => {
        // The host answers each kind of request with its own kind of answer.
        waiting.set(id, {
          resolve: (answer) => resolve(answer as HostRequests[K]['answer']),
          reject
        })
        child.send({ id, type, ...args })
      })
    },
    stop: () => {
      child.kill()
    }
  }
}
