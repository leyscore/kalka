// Builds the page capture (`extension/src/page/main.ts`) as one classic script, for the hosts that
// inject it: `bun extension/scripts/page-capture.ts <file>` writes it where the host ships it from,
// the desktop app's `electron/dist` and the demo site's Worker bundle.
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'

const entry = join(import.meta.dir, '..', 'src', 'page', 'main.ts')

/** The page capture as the source of one classic script. */
export async function buildPageCapture(): Promise<string> {
  const result = await Bun.build({
    entrypoints: [entry],
    target: 'browser',
    format: 'iife',
    minify: true
  })
  const output = result.outputs[0]
  if (!result.success || !output) {
    throw new AggregateError(result.logs, 'The page capture did not build.')
  }
  return output.text()
}

if (import.meta.main) {
  const out = process.argv[2]
  if (!out) {
    console.error('Usage: bun extension/scripts/page-capture.ts <output file>')
    process.exit(1)
  }
  const file = resolve(out)
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, await buildPageCapture())
  console.log(`Page capture built into ${file}`)
}
