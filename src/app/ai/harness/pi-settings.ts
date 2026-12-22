import * as v from 'valibot'

export interface PiAccount {
  /** Pi's agent folder; the Harness companion reuses the sign-ins stored there. */
  agentDir: string
  /** Pi's default model, used when a Kalka Pi profile names none. */
  defaultModel: string | null
  /** Pi keeps sign-ins in `auth.json`; only whether it exists is checked, never its contents. */
  signedIn: boolean
}

/** Pi's `settings.json`, of which only the default model is read; anything unusable counts as none. */
const piSettings = v.fallback(
  v.pipe(
    v.string(),
    v.parseJson(),
    v.object({ defaultModel: v.pipe(v.string(), v.trim(), v.nonEmpty()) })
  ),
  { defaultModel: '' }
)

export function parsePiSettings(text: string): string | null {
  return v.parse(piSettings, text).defaultModel || null
}

/**
 * Looks at Pi's folder (`~/.pi/agent`) on this computer, or answers null without a home folder.
 * The desktop shell allows no more than reading `settings.json` and checking for `auth.json`.
 */
export async function readPiAccount(): Promise<PiAccount | null> {
  const [paths, files] = await Promise.all([
    import('@tauri-apps/api/path'),
    import('@tauri-apps/plugin-fs')
  ])
  const home = await paths.homeDir().catch(() => '')
  if (!home) return null
  const agentDir = await paths.join(home, '.pi', 'agent')
  const [settingsPath, signInsPath] = await Promise.all([
    paths.join(agentDir, 'settings.json'),
    paths.join(agentDir, 'auth.json')
  ])
  const [settings, signedIn] = await Promise.all([
    files.readTextFile(settingsPath).catch(() => ''),
    files.exists(signInsPath).catch(() => false)
  ])
  return { agentDir, defaultModel: parsePiSettings(settings), signedIn }
}
