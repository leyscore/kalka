import { stat } from 'node:fs/promises'

/**
 * Whether Squirrel.Mac can swap the app at `bundle` without a moment where a failure loses it. It
 * moves the running copy into the temporary folder, then the new one into its place. On one
 * volume those are two renames, and a refusal comes before anything moved. Across volumes the old
 * copy is copied out and deleted before the new one is written, and when macOS refuses that write
 * nothing puts the old one back: its installer went with it.
 */
export async function canReplaceInPlace(bundle: string, temporaryFolder: string): Promise<boolean> {
  try {
    const [app, temporary] = await Promise.all([stat(bundle), stat(temporaryFolder)])
    return app.dev === temporary.dev
  } catch {
    return false
  }
}
