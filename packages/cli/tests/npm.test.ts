import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

import { CLI_ENTRY } from './helpers/paths'

setDefaultTimeout(120_000)

const CLI = resolve(dirname(CLI_ENTRY), '..')
let home = ''

/** Runs a program in the folder of the tests, and gives what it says. */
async function run(command: string[], cwd = home) {
  // The desktop app this repository may have built is not beside an installed package.
  const env = { ...process.env, KALKA_RENDER_HOST: join(home, 'none') }
  const program = Bun.spawn(command, { cwd, env, stdout: 'pipe', stderr: 'pipe' })
  const [stdout, stderr] = await Promise.all(
    [program.stdout, program.stderr].map((stream) => new Response(stream).text())
  )
  expect({ exitCode: await program.exited, stderr }).toMatchObject({ exitCode: 0 })
  return { stdout, stderr }
}

const kalka = (...args: string[]) =>
  run(['node', join(home, 'node_modules', 'kalka', 'bin', 'kalka.js'), ...args])

// Away from the repository, where the package finds only what it ships and what it depends on.
beforeAll(async () => {
  home = await realpath(await mkdtemp(join(tmpdir(), 'kalka-npm-')))
  const installed = join(home, 'node_modules', 'kalka')
  await mkdir(dirname(installed))
  await run([process.execPath, join(CLI, 'scripts', 'build-npm.ts'), installed], CLI)
  const { dependencies } = await Bun.file(join(installed, 'package.json')).json()
  for (const name of Object.keys(dependencies)) {
    const from = name === 'tailwindcss' ? join(CLI, '..', 'dom-css') : CLI
    const folder = dirname(Bun.resolveSync(`${name}/package.json`, from))
    await symlink(folder, join(home, 'node_modules', name), 'junction')
  }
})
afterAll(() => rm(home, { recursive: true, force: true }))

test('the npm package brings its fonts and Tailwind', async () => {
  await writeFile(join(home, 'page.html'), '<h1 class="p-4 text-red-500">Hello</h1>')
  const imported = await kalka('import', 'page.html', '-o', 'page.fig', '--tailwind', 'p-4')
  expect(imported.stderr).not.toContain('Could not')

  const drawn = await kalka('export', 'page.fig', '-f', 'png', '-o', 'page.png')
  expect(drawn.stderr).not.toContain('Could not')
  await kalka('export', 'page.fig', '-f', 'html', '-o', 'page.out.html')
  expect(await Bun.file(join(home, 'page.png')).exists()).toBe(true)
  await expect(kalka('export', 'page.fig', '-f', 'pdf')).rejects.toThrow('needs the Kalka app')
})
