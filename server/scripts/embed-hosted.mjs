// Adds the hosted agent engine to the build, or a stub without it.
//
// The engine edits documents for remote agents while the member's Kalka app is closed: it runs
// Kalka's own tools on a room's document, from @kalka/core and @kalka/mcp. Those packages live
// next to this folder in the Kalka repository, so the engine is built from them with Bun:
//   KALKA_HOSTED_ENGINE   a prebuilt engine.js to use instead
// Without the repository (a copy of this folder alone) or without Bun, the server builds a stub:
// remote agents then reach the member's app only, as before.
import { execFileSync } from 'node:child_process'
import { copyFile, writeFile, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const dir = fileURLToPath(new URL('../src/agents/hosted/', import.meta.url))
const entry = fileURLToPath(new URL('../../packages/mcp/src/hosted/engine.ts', import.meta.url))
const builder = fileURLToPath(new URL('./build-hosted.ts', import.meta.url))

// The engine loads on the first agent call: some of its modules set up random IDs or timers
// when they load, which Workers refuse at startup.
const withEngine = `import type { HostedEngine } from './types'
const load = async (): Promise<HostedEngine> =>
  // @ts-ignore: built from the Kalka repository's packages by scripts/embed-hosted.mjs
  ((await import('./engine.js')) as { default: HostedEngine }).default
export default load as (() => Promise<HostedEngine>) | null
`
const stub = `import type { HostedEngine } from './types'
export default null as (() => Promise<HostedEngine>) | null
`

async function exists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

async function main() {
  const prebuilt = process.env.KALKA_HOSTED_ENGINE
  if (prebuilt) {
    await copyFile(prebuilt, `${dir}engine.js`)
    await writeFile(`${dir}module.ts`, withEngine)
    console.log('[kalka] Hosted agents: engine from KALKA_HOSTED_ENGINE')
    return
  }
  if (!(await exists(entry))) {
    await writeFile(`${dir}module.ts`, stub)
    console.log('[kalka] Hosted agents: off (not in the Kalka repository)')
    return
  }
  try {
    execFileSync('bun', [builder, entry, `${dir}engine.js`], { stdio: 'inherit' })
  } catch {
    await writeFile(`${dir}module.ts`, stub)
    console.log('[kalka] Hosted agents: off (Bun could not build the engine)')
    return
  }
  await writeFile(`${dir}module.ts`, withEngine)
  console.log('[kalka] Hosted agents: engine built')
}

await main()
