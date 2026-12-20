import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { readKalkaFolder, writeKalkaFolder } from '@kalka/core/io/formats/kalka'
import { SceneGraph } from '@kalka/scene-graph'

import { CLI_ENTRY } from '#cli-tests/helpers/paths'

setDefaultTimeout(120_000)

async function cli(args: string[]) {
  const proc = Bun.spawn([process.execPath, CLI_ENTRY, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
    env: { ...process.env, KALKA_LAYOUT: 'stored' }
  })
  const stderr = await new Response(proc.stderr).text()
  return { stderr, exitCode: await proc.exited }
}

/** A two-page Kalka folder, the second page edited by hand. */
async function folder(): Promise<{ dir: string; edited: string }> {
  const graph = new SceneGraph()
  const home = graph.getPages()[0]
  graph.updateNode(home.id, { name: 'Home' })
  graph.createNode('FRAME', home.id, { name: 'Hero', width: 320, height: 200 })
  const about = graph.addPage('About')
  graph.createNode('FRAME', about.id, { name: 'Story', width: 320, height: 200 })
  const dir = await mkdtemp(join(tmpdir(), 'kalka-folder-write-'))
  for (const file of await writeKalkaFolder(graph)) {
    await mkdir(dirname(join(dir, file.path)), { recursive: true })
    await writeFile(join(dir, file.path), file.content)
  }
  const aboutPath = join(dir, 'pages/about.html')
  const edited = (await readFile(aboutPath, 'utf8')).replace('<body', '<!-- by hand -->\n<body')
  await writeFile(aboutPath, edited)
  return { dir, edited }
}

describe('--write on a Kalka folder', () => {
  test('saves the folder in place, rewriting only the page the script changed', async () => {
    const { dir, edited } = await folder()
    const styles = await readFile(join(dir, 'styles.css'), 'utf8')
    const script = "figma.root.children[0].children[0].name = 'Renamed hero'"
    const run = await cli(['eval', dir, '-c', script, '-w', '-q'])
    expect(run.exitCode).toBe(0)

    expect(await readFile(join(dir, 'pages/home.html'), 'utf8')).toContain('Renamed hero')
    expect(await readFile(join(dir, 'pages/about.html'), 'utf8')).toBe(edited)
    expect(await readFile(join(dir, 'styles.css'), 'utf8')).toBe(styles)
    const files = new Map<string, Uint8Array>()
    for (const path of ['project.json', 'pages/home.html', 'pages/about.html'])
      files.set(path, new Uint8Array(await readFile(join(dir, path))))
    const names = [...readKalkaFolder(files).getAllNodes()].map((node) => node.name)
    expect(names).toContain('Renamed hero')
  })
})
