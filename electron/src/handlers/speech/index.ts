import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { app } from 'electron'
import * as v from 'valibot'

import { registerAll } from '../../ipc'
import { bestInstalledModel } from './installed'
import { pcmWav } from './wav'

/**
 * Speech models already on this computer, for the chat's dictation: the one macOS 26 ships,
 * through `kalka-speech`, and Whisper models other dictation apps downloaded, through the
 * bundled whisper.cpp. Both run here; the audio never leaves the computer.
 */
const TRANSCRIBE_TIMEOUT_MS = 120_000
/** The system downloads its model for a language once, which can take a while. */
const PREPARE_TIMEOUT_MS = 10 * 60_000
const STATUS_TIMEOUT_MS = 10_000

const LOCALE = v.pipe(v.string(), v.regex(/^[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]{2,8}){0,3}$/u))
const SystemStatus = v.object({ available: v.boolean(), installed: v.boolean() })
const Transcription = v.object({
  engine: v.picklist(['system', 'installed']),
  language: LOCALE,
  samples: v.instance(Float32Array)
})

export interface SpeechStatus {
  /** macOS's own model: whether it knows the language, and whether it is downloaded. */
  system: v.InferOutput<typeof SystemStatus>
  /** The best model another app left on this computer, named for the person. */
  installed: { app: string; model: string } | null
}

const NO_SYSTEM = { available: false, installed: false }

/** A helper the build puts in the app's resources (`scripts/build-speech.ts`). */
export function nativeHelper(name: 'kalka-speech' | 'whisper-cli'): string | null {
  const file = process.platform === 'win32' ? `${name}.exe` : name
  const path = app.isPackaged
    ? join(process.resourcesPath, 'native', file)
    : join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'bin', file)
  return existsSync(path) ? path : null
}

function run(helper: string | null, args: string[], timeout: number): Promise<string> {
  if (!helper) return Promise.reject(new Error('unavailable'))
  return new Promise((resolve, reject) => {
    execFile(helper, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error)
      else resolve(stdout.trim())
    })
  })
}

async function systemStatus(language: string): Promise<SpeechStatus['system']> {
  if (process.platform !== 'darwin') return NO_SYSTEM
  try {
    const output = await run(nativeHelper('kalka-speech'), ['status', language], STATUS_TIMEOUT_MS)
    return v.parse(SystemStatus, JSON.parse(output))
  } catch {
    return NO_SYSTEM
  }
}

/** whisper.cpp's two-letter language, or `auto` for a tag it cannot read. */
export function whisperLanguage(language: string): string {
  return /^[a-z]{2}/iu.exec(language)?.[0].toLowerCase() ?? 'auto'
}

async function withRecording<T>(
  samples: Float32Array,
  use: (file: string) => Promise<T>
): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'kalka-speech-'))
  try {
    const file = join(folder, 'dictation.wav')
    await writeFile(file, pcmWav(samples))
    return await use(file)
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

export function speechHandlers() {
  return {
    /** What this computer already has for `language`. */
    async status(_context: unknown, language: unknown): Promise<SpeechStatus> {
      if (!v.is(LOCALE, language)) return { system: NO_SYSTEM, installed: null }
      const [system, model] = await Promise.all([
        systemStatus(language),
        nativeHelper('whisper-cli') ? bestInstalledModel(language) : Promise.resolve(null)
      ])
      return { system, installed: model && { app: model.app, model: model.name } }
    },
    /** Asks macOS to download its model for the language, ahead of the first dictation. */
    async prepare(_context: unknown, language: unknown): Promise<boolean> {
      if (!v.is(LOCALE, language)) return false
      try {
        await run(nativeHelper('kalka-speech'), ['prepare', language], PREPARE_TIMEOUT_MS)
        return true
      } catch {
        return false
      }
    },
    /** The text of a recording, 16 kHz mono samples, with the engine `status` offered. */
    async transcribe(_context: unknown, request: unknown): Promise<string> {
      const { engine, language, samples } = v.parse(Transcription, request)
      if (engine === 'system') {
        return withRecording(samples, (file) =>
          run(nativeHelper('kalka-speech'), ['transcribe', language, file], TRANSCRIBE_TIMEOUT_MS)
        )
      }
      const model = await bestInstalledModel(language)
      if (!model) throw new Error('No installed model')
      return withRecording(samples, (file) =>
        run(
          nativeHelper('whisper-cli'),
          [
            '--model',
            model.path,
            '--file',
            file,
            '--language',
            whisperLanguage(language),
            '--no-timestamps',
            '--no-prints'
          ],
          TRANSCRIBE_TIMEOUT_MS
        ).then((text) => text.replaceAll(/\s+/gu, ' '))
      )
    }
  }
}

export function registerSpeechHandlers(): void {
  registerAll(speechHandlers(), 'speech')
}
