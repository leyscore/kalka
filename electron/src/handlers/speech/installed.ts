import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { parakeetSpeaks } from './catalog'

/**
 * Whisper models other dictation apps already downloaded, in whisper.cpp's format
 * (`ggml-<model>.bin`), which Kalka's bundled whisper.cpp runs as they are. Reusing one spares
 * the person a download and gives them the model they chose. Apps that keep Core ML models
 * (Hex, Superwhisper) or transcribe in the cloud (Wispr Flow) have nothing to share here.
 *
 * Only these folders are read, never another app's sandbox container, which macOS would ask
 * the person about.
 */
export interface ModelFolder {
  app: string
  path: string
}

export interface InstalledModel {
  app: string
  /** The model's name, such as `large-v3-turbo-q5_0`. */
  name: string
  path: string
  bytes: number
}

const MODEL_FILE = /^ggml-([\w.-]+)\.bin$/u
/** Below this a file is a test model or a voice-activity model, not one that transcribes. */
const MIN_MODEL_BYTES = 30 * 1024 * 1024
/** Apps nest models a level or two down, by provider or by model. */
const MAX_DEPTH = 3

export function modelFolders(
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
  env: NodeJS.ProcessEnv = process.env
): ModelFolder[] {
  const openWhispr = {
    app: 'OpenWhispr',
    path: join(home, '.cache', 'openwhispr', 'whisper-models')
  }
  if (platform === 'darwin') {
    const support = join(home, 'Library', 'Application Support')
    return [
      { app: 'MacWhisper', path: join(support, 'MacWhisper', 'Models') },
      { app: 'VoiceInk', path: join(support, 'com.prakashjoshipax.VoiceInk', 'WhisperModels') },
      { app: 'Handy', path: join(support, 'com.pais.handy', 'models') },
      { app: 'Buzz', path: join(home, 'Library', 'Caches', 'Buzz') },
      openWhispr
    ]
  }
  if (platform === 'win32') {
    const roaming = env.APPDATA ?? join(home, 'AppData', 'Roaming')
    const local = env.LOCALAPPDATA ?? join(home, 'AppData', 'Local')
    return [
      { app: 'Handy', path: join(roaming, 'com.pais.handy', 'models') },
      { app: 'Buzz', path: join(local, 'Buzz', 'Buzz', 'Cache') },
      openWhispr
    ]
  }
  const data = env.XDG_DATA_HOME ?? join(home, '.local', 'share')
  const cache = env.XDG_CACHE_HOME ?? join(home, '.cache')
  return [
    { app: 'Handy', path: join(data, 'com.pais.handy', 'models') },
    { app: 'Buzz', path: join(cache, 'Buzz') },
    { app: 'OpenWhispr', path: join(cache, 'openwhispr', 'whisper-models') }
  ]
}

/** Parakeet models run with `parakeet-cli`; every other model here is Whisper's. */
export function isParakeet(name: string): boolean {
  return name.includes('parakeet')
}

/** How well a Whisper model transcribes, from its name: larger and newer is better. */
export function modelRank(name: string): number {
  const ranks: [RegExp, number][] = [
    [/parakeet/u, 7],
    [/large-v3-turbo|turbo/u, 6],
    [/large-v3/u, 5],
    [/large/u, 4],
    [/medium/u, 3],
    [/small/u, 2],
    [/base/u, 1],
    [/tiny/u, 0]
  ]
  return ranks.find(([pattern]) => pattern.test(name))?.[1] ?? -1
}

/** Whether a model understands `language`: the `.en` models know English only. */
export function speaksLanguage(name: string, language: string): boolean {
  if (isParakeet(name)) return parakeetSpeaks(language)
  return !/\.en(?:[-_.]|$)/u.test(name) || language.toLowerCase().startsWith('en')
}

async function findModels(
  folder: ModelFolder,
  path: string,
  depth: number
): Promise<InstalledModel[]> {
  let entries
  try {
    entries = await readdir(path, { withFileTypes: true })
  } catch {
    return []
  }
  const found: InstalledModel[] = []
  for (const entry of entries) {
    const full = join(path, entry.name)
    if (entry.isDirectory() && depth < MAX_DEPTH) {
      found.push(...(await findModels(folder, full, depth + 1)))
      continue
    }
    const name = MODEL_FILE.exec(entry.name)?.[1]
    if (!name || !entry.isFile()) continue
    try {
      const { size } = await stat(full)
      if (size >= MIN_MODEL_BYTES) found.push({ app: folder.app, name, path: full, bytes: size })
    } catch {
      // A file another app is still downloading, or just removed.
    }
  }
  return found
}

/** Every model the folders hold, best first. */
export async function installedModels(
  folders: ModelFolder[] = modelFolders()
): Promise<InstalledModel[]> {
  const lists = await Promise.all(folders.map((folder) => findModels(folder, folder.path, 0)))
  return lists
    .flat()
    .filter((model) => modelRank(model.name) >= 0)
    .toSorted((a, b) => modelRank(b.name) - modelRank(a.name) || b.bytes - a.bytes)
}

/** The best model for `language`, or null when no app left one that speaks it. */
export async function bestInstalledModel(
  language: string,
  folders?: ModelFolder[]
): Promise<InstalledModel | null> {
  const models = await installedModels(folders)
  return models.find((model) => speaksLanguage(model.name, language)) ?? null
}
