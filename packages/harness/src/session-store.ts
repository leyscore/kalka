import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import type { HarnessResumeState } from './backends/types'

const MAX_STATE_BYTES = 2 ** 20
/** A session id names a file, so it can neither hide nor leave the folder. */
const SESSION_ID = /^[a-z\d][\w.-]{0,127}$/i

export interface ResumeStateStore {
  /** The state of a session, if one is kept. */
  load(id: string): Promise<HarnessResumeState | undefined>
  /** Keeps a state in place of the session's last one. */
  save(id: string, state: HarnessResumeState): Promise<void>
  remove(id: string): Promise<void>
}

function isResumeState(value: unknown): value is HarnessResumeState {
  if (typeof value !== 'object' || value === null || !('data' in value)) return false
  const { type, specificationVersion, harnessId } = value as Partial<HarnessResumeState>
  return (
    type === 'resume-session' &&
    specificationVersion === 'harness-v1' &&
    typeof harnessId === 'string'
  )
}

/** Keeps each session's state in a file of its own that only this user can read. */
export class FileResumeStateStore implements ResumeStateStore {
  readonly #folder: string

  constructor(folder: string) {
    this.#folder = folder
  }

  #fileOf(sessionId: string): string {
    if (!SESSION_ID.test(sessionId)) throw new Error('Invalid harness session ID')
    return path.join(this.#folder, `${sessionId}.json`)
  }

  async load(sessionId: string): Promise<HarnessResumeState | undefined> {
    const content = await readFile(this.#fileOf(sessionId)).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined
      throw error
    })
    if (!content) return undefined
    if (content.byteLength > MAX_STATE_BYTES)
      throw new Error('Persisted harness state exceeds the size limit')
    const state: unknown = JSON.parse(content.toString())
    if (!isResumeState(state)) throw new Error('Persisted harness state is invalid')
    return state
  }

  /** Writes beside the file and renames over it, so a reader never finds half a state. */
  async save(sessionId: string, state: HarnessResumeState): Promise<void> {
    const file = this.#fileOf(sessionId)
    const content = JSON.stringify(state)
    if (Buffer.byteLength(content) > MAX_STATE_BYTES)
      throw new Error('Harness state exceeds the persistence size limit')
    await mkdir(this.#folder, { recursive: true, mode: 0o700 })
    const draft = `${file}.${randomUUID()}.tmp`
    try {
      await writeFile(draft, content, { flag: 'wx', mode: 0o600 })
      await rename(draft, file)
    } catch (error) {
      await rm(draft, { force: true })
      throw error
    }
  }

  async remove(sessionId: string): Promise<void> {
    await rm(this.#fileOf(sessionId), { force: true })
  }
}
