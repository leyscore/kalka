import { $ } from 'bun'
import * as v from 'valibot'

/** Runs Plugin API code in the document Figma shows, through its remote debugging port. */
export async function runInFigma(code: string): Promise<void> {
  await $`figma-use eval ${code}`.quiet()
}

export async function askFigma<Schema extends v.GenericSchema>(
  code: string,
  schema: Schema
): Promise<v.InferOutput<Schema>> {
  const answer = await $`figma-use eval --json --timeout 60 ${code}`.quiet().text()
  return v.parse(v.pipe(v.string(), v.parseJson(), schema), answer)
}

export async function exportFromFigma(nodeId: string, file: string, scale: number): Promise<void> {
  await $`figma-use export node ${nodeId} --output ${file} --scale ${String(scale)}`.quiet()
}

export async function selectedInFigma(): Promise<string | undefined> {
  const selection = await $`figma-use selection get --json`.quiet().text()
  const Selection = v.pipe(v.string(), v.parseJson(), v.array(v.looseObject({ id: v.string() })))
  return v.parse(Selection, selection).at(0)?.id
}

export async function requireFigma(): Promise<void> {
  const { exitCode } = await $`figma-use status`.quiet().nothrow()
  if (exitCode === 0) return
  throw new Error(
    'figma-use is not connected. Start Figma with:\n  open -a Figma --args --remote-debugging-port=9222'
  )
}

/** Brings Figma to the front and presses ⌘ with a key, then leaves it the time to answer. */
export async function pressInFigma(key: 'c' | 'v', settle: number): Promise<void> {
  await $`osascript -e 'tell application "Figma" to activate'`.quiet()
  await Bun.sleep(500)
  const keystroke = `tell application "System Events" to keystroke "${key}" using command down`
  await $`osascript -e ${keystroke}`.quiet()
  await Bun.sleep(settle)
}

/** The HTML on the Mac's clipboard, which is where Figma puts what it copies. */
export async function clipboardHTML(): Promise<string | null> {
  const script =
    'import AppKit; if let html = NSPasteboard.general.string(forType: .html) { print(html) } else { exit(1) }'
  const result = await $`swift -e ${script}`.quiet().nothrow()
  return result.exitCode === 0 ? result.text().trim() : null
}
